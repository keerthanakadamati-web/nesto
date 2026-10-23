import { expect, test } from "bun:test";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";

test("configuration approval, future rates, immutable bills and reminder rules (rolled back)", async () => {
  if (!process.env.SUPABASE_DB_URL) throw new Error("Transactional test access required");
  const db = postgres(process.env.SUPABASE_DB_URL, { max: 1, prepare: false });
  const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const ids = {};
  let assertions = 0;
  try {
    for (const role of ["president", "secretary", "admin", "resident", "treasurer"]) {
      const result = await admin.auth.admin.createUser({ email: `settings-${crypto.randomUUID()}@example.com`, password: `X!${crypto.randomUUID()}a9`, email_confirm: true });
      if (result.error || !result.data.user) throw new Error("Test account setup failed");
      ids[role] = result.data.user.id;
    }
    await db.begin(async (tx) => {
      const rows = await tx`select * from public.society_settings where id=true`;
      const settings = rows[0];
      // Role assignments and every financial/configuration change roll back.
      for (const [role, id] of Object.entries(ids)) await tx`insert into public.user_roles(user_id,role) values(${id},${role})`;
      const as = async (role) => {
        await tx`select set_config('request.jwt.claim.sub',${ids[role]},true),set_config('request.jwt.claims',${JSON.stringify({ sub: ids[role], role: "authenticated" })},true)`;
        await tx`set local role authenticated`;
      };
      const elevated = async () => { await tx`reset role`; await tx`select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true)`; };
      const denied = async (operation) => {
        let failed = false;
        try { await tx.savepoint(operation); } catch { failed = true; }
        expect(failed).toBe(true); assertions++;
      };
      const equal = (actual, expected) => { expect(actual).toEqual(expected); assertions++; };
      const future = (await tx`select (date_trunc('month',now() at time zone 'Asia/Kolkata')+interval '24 months')::date::text as month`)[0].month;
      const before = await tx`select flat_id::text,bill_month::text,amount::text,due_date::text from public.maintenance_bills order by flat_id,bill_month`;
      await as("secretary");
      await denied((q) => q`update public.society_settings set reminder_start_day=5 where id=true`);
      const proposal = (await tx`select public.submit_change('society_settings','update','true',${JSON.stringify({ monthly_amount: 2000, effective_month: future })}::jsonb) as id`)[0].id;
      equal(Number((await tx`select monthly_amount from public.society_settings where id=true`)[0].monthly_amount), Number(settings.monthly_amount));
      await denied((q) => q`select public.decide_change(${proposal},true,'Cannot self approve')`);
      await as("president");
      await tx`select public.decide_change(${proposal},true,'Test approval')`;
      equal(Number((await tx`select (public.maintenance_rate(${future}::date)).monthly_amount as amount`)[0].amount), 2000);
      equal((await tx`select status from public.change_proposals where id=${proposal}`)[0].status, "approved");
      await denied((q) => q`select public.decide_change(${proposal},true,'Replay')`);
      equal(await tx`select flat_id::text,bill_month::text,amount::text,due_date::text from public.maintenance_bills order by flat_id,bill_month`, before);
      await denied((q) => q`update public.maintenance_bills set amount=1`);
      await denied((q) => q`update public.society_settings set monthly_amount=0 where id=true`);
      await denied((q) => q`update public.society_settings set due_day=32 where id=true`);
      await denied((q) => q`update public.society_settings set reminder_start_day=0 where id=true`);
      await denied((q) => q`update public.society_settings set reminder_timezone='Not/AZone' where id=true`);
      await denied((q) => q`update public.society_settings set effective_month=date_trunc('month',now())::date where id=true`);
      await as("secretary");
      const rejected = (await tx`select public.submit_change('society_settings','update','true','{"reminder_start_day":5}'::jsonb) as id`)[0].id;
      await as("president"); await tx`select public.decide_change(${rejected},false,'Keep saved rules')`;
      equal((await tx`select reminder_start_day from public.society_settings where id=true`)[0].reminder_start_day, settings.reminder_start_day);
      for (const role of ["treasurer", "resident"]) {
        await as(role);
        // RLS can reject or silently affect zero rows; neither may change settings.
        try { await tx.savepoint((q) => q`update public.society_settings set reminder_start_day=9 where id=true`); } catch {}
        await denied((q) => q`select public.submit_change('society_settings','update','true','{"reminder_start_day":9}'::jsonb)`);
        await elevated(); equal((await tx`select reminder_start_day from public.society_settings where id=true`)[0].reminder_start_day, settings.reminder_start_day);
      }
      await as("admin"); await tx`update public.society_settings set reminder_start_day=4,reminder_time='10:00',reminder_timezone='Asia/Kolkata',reminders_enabled=true where id=true`;
      await elevated();
      for (const day of [1,2,3]) equal((await tx`select public.reminder_is_due(${`2026-10-0${day}T04:30:00Z`}::timestamptz) as due`)[0].due, false);
      equal((await tx`select public.reminder_is_due('2026-10-04T04:29:00Z') as due`)[0].due, false);
      equal((await tx`select public.reminder_is_due('2026-10-04T04:30:00Z') as due`)[0].due, true);
      await tx`update public.society_settings set reminders_enabled=false where id=true`;
      equal((await tx`select public.reminder_is_due('2026-10-04T05:30:00Z') as due`)[0].due, false);
      // Deduplication and payment stopping use isolated flat and payment records.
      const flat = crypto.randomUUID();
      await tx`insert into public.flats(id,flat_number,resident_name,mobile,billing_start) values(${flat},${'settings-'+flat},'Settings test','0000000000',date_trunc('month',now() at time zone 'Asia/Kolkata')::date)`;
      await tx`select public.freeze_monthly_bills()`;
      equal(Number((await tx`select count(*) from public.maintenance_bills where flat_id=${flat}`)[0].count),1);
      await tx`select public.freeze_monthly_bills()`;
      equal(Number((await tx`select count(*) from public.maintenance_bills where flat_id=${flat}`)[0].count),1);
      await tx`insert into public.maintenance_reminders(flat_id,reminder_date,amount_due) values(${flat},current_date,1500)`;
      await denied((q) => q`insert into public.maintenance_reminders(flat_id,reminder_date,amount_due) values(${flat},current_date,1500)`);
      await tx`update public.society_settings set payment_notifications=false where id=true`;
      const due = Number((await tx`select outstanding from public.flat_accounts where id=${flat}`)[0].outstanding);
      const payment = (await tx`insert into public.payments(flat_id,amount,method,status,paid_on) values(${flat},${due},'upi','pending',current_date) returning id`)[0].id;
      equal(Number((await tx`select outstanding from public.flat_accounts where id=${flat}`)[0].outstanding),due);
      await tx`update public.payments set status='confirmed' where id=${payment}`;
      equal(Number((await tx`select outstanding from public.flat_accounts where id=${flat}`)[0].outstanding),0);
      // Force rollback of every change, even on success; no emails are requested.
      throw new Error("ROLLBACK_VERIFIED_SETTINGS");
    });
  } catch (error) {
    if (error.message !== "ROLLBACK_VERIFIED_SETTINGS") throw new Error("Settings test failed after " + assertions + " assertions: " + (error.code ?? "assertion"));
  } finally { await db.end(); for (const id of Object.values(ids)) { const result = await admin.auth.admin.deleteUser(id); if (result.error) throw new Error("Test account cleanup failed"); } }
  expect(assertions).toBeGreaterThanOrEqual(29);
}, 120000);