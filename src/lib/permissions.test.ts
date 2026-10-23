import { describe, expect, test } from "bun:test";
import postgres from "postgres";
import { canWriteLive, isCommittee, primaryRole } from "./permissions";

test("existing admin and President retain live-write access", () => {
  expect(canWriteLive("admin")).toBe(true);
  expect(canWriteLive("president")).toBe(true);
});
test("Secretary and Treasurer cannot write live records", () => {
  expect(canWriteLive("secretary")).toBe(false);
  expect(canWriteLive("treasurer")).toBe(false);
});
test("owner navigation remains separate", () => {
  expect(isCommittee("resident")).toBe(false);
  expect(primaryRole([{ role: "secretary" }, { role: "resident" }])).toBe("secretary");
});

const url = process.env.SUPABASE_DB_URL;
describe.skipIf(!url)("database permission foundation (all fixtures rolled back)", () => {
  test("role matrix, direct writes, owner isolation and privileged RPCs", async () => {
    if (!url) throw new Error("Missing test connection");
    const db = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
    const ids = Object.fromEntries(["admin", "president", "secretary", "treasurer", "resident", "other"].map((r) => [r, crypto.randomUUID()]));
    const flatId = crypto.randomUUID();
    const rollback = new Error("rollback test fixtures");
    let completed = false;
    try {
      await db.begin(async (tx) => {
        for (const role of ["admin", "president", "secretary", "treasurer", "resident"]) {
          await tx`INSERT INTO public.user_roles(user_id,role) VALUES (${ids[role]},${role}::public.app_role)`;
        }
        await tx`INSERT INTO public.flats(id,flat_number,resident_name,mobile,resident_user_id) VALUES (${flatId},${'test-'+flatId},'Permission test','0000000000',${ids.resident})`;
        const asRole = async (role: string) => {
          await tx.unsafe("RESET ROLE");
          await tx`SELECT set_config('request.jwt.claim.sub',${ids[role]},true),set_config('request.jwt.claims',${JSON.stringify({ sub: ids[role], role: "authenticated" })},true)`;
          await tx.unsafe("SET LOCAL ROLE authenticated");
        };
        const denied = async (action: () => Promise<unknown>) => {
          let failed = false;
          try { await tx.savepoint(async () => { await action(); }); } catch { failed = true; }
          expect(failed).toBe(true);
        };
        for (const role of ["admin", "president"]) {
          await asRole(role);
          const [p] = await tx`SELECT public.has_permission('admin.write') admin,public.has_permission('finance.write') finance,public.has_permission('roles.manage') roles`;
          expect(p).toEqual({ admin: true, finance: true, roles: true });
          const rows = await tx`UPDATE public.flats SET mobile='0000000000' WHERE id=${flatId} RETURNING id`;
          expect(rows.length).toBe(1);
          await denied(() => tx`SELECT public.set_committee_role(${ids[role]},'resident')`);
        }
        for (const role of ["secretary", "treasurer"]) {
          await asRole(role);
          const [p] = await tx`SELECT public.has_permission('admin.read') admin,public.has_permission('finance.read') finance,public.has_permission('finance.write') write,public.has_permission('changes.approve') approve`;
          expect(p).toEqual({ admin: role === "secretary", finance: true, write: false, approve: false });
          expect((await tx`SELECT id FROM public.finance_accounts WHERE id=${flatId}`).length).toBe(1);
          expect((await tx`SELECT id FROM public.flats WHERE id=${flatId}`).length).toBe(role === "secretary" ? 1 : 0);
          expect((await tx`UPDATE public.flats SET mobile='bad' WHERE id=${flatId} RETURNING id`).length).toBe(0);
          await denied(() => tx`INSERT INTO public.expenses(category,amount) VALUES ('permission test',1)`);
          await denied(() => tx`SELECT public.set_committee_role(${ids.resident},'president')`);
          expect((await tx`SELECT public.claim_first_admin() ok`)[0]?.ok).toBe(false);
          await denied(() => tx`SELECT public.update_my_flat_tenant(${flatId},'owner','','','')`);
        }
        await asRole("resident");
        expect((await tx`SELECT id FROM public.flats WHERE id=${flatId}`).length).toBe(1);
        expect((await tx`SELECT id FROM public.finance_accounts`).length).toBe(0);
        expect((await tx`SELECT * FROM public.expenses`).length).toBe(0);
        await tx`SELECT public.update_my_flat_tenant(${flatId},'owner','','','')`;
        await tx`INSERT INTO public.payments(flat_id,amount,method,status) VALUES (${flatId},1,'upi','pending')`;
        await asRole("other");
        expect((await tx`SELECT id FROM public.flats WHERE id=${flatId}`).length).toBe(0);
        expect((await tx`SELECT id FROM public.payments WHERE flat_id=${flatId}`).length).toBe(0);
        await denied(() => tx`SELECT public.update_my_flat_tenant(${flatId},'owner','','','')`);
        await denied(() => tx`INSERT INTO public.payments(flat_id,amount,method,status) VALUES (${flatId},1,'upi','pending')`);
        completed = true;
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
    finally { await db.end(); }
    expect(completed).toBe(true);
  }, 30000);
});