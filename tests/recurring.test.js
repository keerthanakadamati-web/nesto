import { test, expect } from "bun:test";
import { createClient } from "@supabase/supabase-js";

test("Recurring expenses: permissions, generation, duplicate prevention, payment, approval and report totals", async () => {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Recurring tests require backend test configuration");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const ids = {}, clients = {}, proposalIds = [];
  const scheduleIds = [], entryIds = [], expenseIds = [];
  const create = async (role) => {
    const email = `recurring-${crypto.randomUUID()}@example.com`, password = `X!${crypto.randomUUID()}a9`;
    const res = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (res.error || !res.data.user) throw new Error("Test account setup failed");
    ids[role] = res.data.user.id;
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    if ((await client.auth.signInWithPassword({ email, password })).error) throw new Error("Test sign-in failed");
    clients[role] = client;
    if ((await admin.from("user_roles").insert({ user_id: ids[role], role })).error) throw new Error("Test role setup failed");
  };
  try {
    for (const role of ["president", "secretary", "treasurer", "resident", "admin"]) await create(role);
    const tag = crypto.randomUUID().slice(0, 8);
    const month = "2099-03";

    // Residents and Secretary cannot read salary details; committee finance roles can.
    const seed = await admin.from("recurring_expenses").insert({ name: `Watchman salary ${tag}`, category: "Watchman / Security Guard Salary", expected_amount: 9000, due_day: 5, vendor: "Test Guard", start_date: "2099-01-01", frequency: "monthly", created_by: ids.admin }).select("id").single();
    expect(seed.error).toBeNull();
    scheduleIds.push(seed.data.id);
    expect((await clients.resident.from("recurring_expenses").select("id")).data.length).toBe(0);
    expect((await clients.secretary.from("recurring_expenses").select("id")).data.length).toBe(0);
    expect((await clients.treasurer.from("recurring_expenses").select("id")).data.length).toBe(1);

    // Only Admin/President write schedules directly; Treasurer and Secretary are blocked from live writes.
    expect((await clients.treasurer.from("recurring_expenses").insert({ name: "x", category: "x", expected_amount: 1, due_day: 1, start_date: "2099-01-01" })).error).not.toBeNull();
    expect((await clients.secretary.from("recurring_expenses").update({ name: "x" }).eq("id", seed.data.id)).error).not.toBeNull();
    expect((await clients.president.from("recurring_expenses").update({ vendor: "Test Guard Jr" }).eq("id", seed.data.id)).error).toBeNull();

    // Generation creates one entry per schedule and period, never duplicates.
    expect((await clients.resident.rpc("generate_recurring_entries", { _month: month })).error).not.toBeNull();
    expect((await clients.secretary.rpc("generate_recurring_entries", { _month: month })).error).not.toBeNull();
    const gen = await clients.treasurer.rpc("generate_recurring_entries", { _month: month });
    expect(gen.error).toBeNull();
    expect(gen.data).toBe(1);
    const genAgain = await clients.admin.rpc("generate_recurring_entries", { _month: month });
    expect(genAgain.error).toBeNull();
    expect(genAgain.data).toBe(0);
    const entry = (await admin.from("recurring_entries").select("*").eq("recurring_id", seed.data.id).eq("period", month).single()).data;
    entryIds.push(entry.id);
    expect(entry.status).toBe("planned");
    expect(Number(entry.expected_amount)).toBe(9000);

    // Creating an entry must not create an expense or mark anything paid.
    expect((await admin.from("expenses").select("id").eq("expense_month", month)).data.length).toBe(0);

    // Treasurer cannot record payment directly; the payment goes through President approval.
    expect((await clients.treasurer.rpc("pay_recurring_entry", { _entry: entry.id, _amount: 9500, _paid_on: "2099-03-05", _method: "cash", _reference: "r1", _notes: "extra bonus" })).error).not.toBeNull();
    const proposal = await clients.treasurer.rpc("submit_change", { _module: "recurring_entries", _action: "update", _key: entry.id, _values: { status: "paid", actual_amount: 9500, paid_on: "2099-03-05", method: "cash", payment_reference: "r1", notes: "extra bonus" } });
    expect(proposal.error).toBeNull();
    proposalIds.push(proposal.data);
    expect((await admin.from("recurring_entries").select("status").eq("id", entry.id).single()).data.status).toBe("planned");
    // Treasurer can see own pending proposal; a duplicate proposal for the same entry is blocked.
    expect((await clients.treasurer.from("change_proposals").select("id").eq("id", proposal.data)).data.length).toBe(1);
    expect((await clients.treasurer.rpc("submit_change", { _module: "recurring_entries", _action: "update", _key: entry.id, _values: { status: "paid", actual_amount: 1, paid_on: "2099-03-06", method: "cash" } })).error).not.toBeNull();
    // Treasurer cannot approve; President approval pays the entry and creates the actual expense.
    expect((await clients.treasurer.rpc("decide_change", { _id: proposal.data, _approve: true, _comment: "" })).error).not.toBeNull();
    expect((await clients.president.rpc("decide_change", { _id: proposal.data, _approve: true, _comment: "ok" })).error).toBeNull();
    const paid = (await admin.from("recurring_entries").select("*").eq("id", entry.id).single()).data;
    expect(paid.status).toBe("paid");
    expect(Number(paid.actual_amount)).toBe(9500);
    expect(paid.expense_id).not.toBeNull();
    expenseIds.push(paid.expense_id);
    const expense = (await admin.from("expenses").select("*").eq("id", paid.expense_id).single()).data;
    expect(Number(expense.amount)).toBe(9500);
    expect(expense.expense_month).toBe(month);
    expect(expense.category).toBe("Watchman / Security Guard Salary");
    expect(expense.description).toContain("Watchman salary");

    // Admin pays a second schedule directly; paying twice is rejected.
    const second = await admin.from("recurring_expenses").insert({ name: `Lift AMC ${tag}`, category: "Lift Maintenance / AMC", expected_amount: 3000, due_day: 10, start_date: "2099-01-01", frequency: "quarterly", created_by: ids.admin }).select("id").single();
    scheduleIds.push(second.data.id);
    const gen2 = await clients.admin.rpc("generate_recurring_entries", { _month: month });
    expect(gen2.data).toBe(1);
    const entry2 = (await admin.from("recurring_entries").select("*").eq("recurring_id", second.data.id).eq("period", month).single()).data;
    entryIds.push(entry2.id);
    expect((await clients.admin.rpc("pay_recurring_entry", { _entry: entry2.id, _amount: 3000, _paid_on: "2099-03-10", _method: "online", _reference: "upi-1", _notes: "" })).error).toBeNull();
    const paid2 = (await admin.from("recurring_entries").select("expense_id").eq("id", entry2.id).single()).data;
    expenseIds.push(paid2.expense_id);
    expect((await clients.admin.rpc("pay_recurring_entry", { _entry: entry2.id, _amount: 3000, _paid_on: "2099-03-10", _method: "online", _reference: "", _notes: "" })).error).not.toBeNull();

    // Paused and ended schedules generate nothing; history is preserved.
    expect((await clients.president.from("recurring_expenses").update({ status: "paused" }).eq("id", second.data.id)).error).toBeNull();
    const gen3 = await clients.admin.rpc("generate_recurring_entries", { _month: "2099-04" });
    expect(gen3.data).toBe(1); // only the still-active monthly schedule
    expect((await admin.from("recurring_entries").select("id").eq("recurring_id", second.data.id).eq("period", "2099-04")).data.length).toBe(0);
    expect((await admin.from("expenses").select("id").eq("id", paid2.expense_id)).data.length).toBe(1);

    // Report totals count each paid recurring expense exactly once.
    const total = (await admin.from("expenses").select("amount").eq("expense_month", month)).data.reduce((t, e) => t + Number(e.amount), 0);
    expect(total).toBe(12500);
  } finally {
    for (const id of expenseIds) await admin.from("expenses").delete().eq("id", id);
    for (const id of entryIds) await admin.from("recurring_entries").delete().eq("id", id);
    for (const id of scheduleIds) await admin.from("recurring_expenses").delete().eq("id", id);
    for (const id of proposalIds) {
      await admin.from("change_audit").delete().eq("proposal_id", id);
      await admin.from("change_proposals").delete().eq("id", id);
    }
    for (const role of Object.keys(ids)) {
      await admin.from("user_roles").delete().eq("user_id", ids[role]);
      await admin.auth.admin.deleteUser(ids[role]);
    }
  }
}, 120000);
