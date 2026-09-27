import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import {
  ClayButton,
  Eyebrow,
  Field,
  Modal,
  Notice,
  Panel,
  PrimaryButton,
  QuietButton,
  Tile,
} from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { rupees, shortDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/expenses")({
  head: () => ({
    meta: [
      { title: "Monthly expenses — Labanya Enclave Accounts" },
      { name: "description", content: "Add, edit and review the society's monthly expenses." },
      { property: "og:title", content: "Monthly expenses — Labanya Enclave Accounts" },
      { property: "og:description", content: "Society expense list for the committee." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ExpensesPage,
});

export type Expense = {
  id: string;
  expense_date: string;
  category: string;
  description: string;
  amount: number;
  paid_by: string;
  method: string;
  notes: string | null;
};

export function monthRange(month: string) {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const start = `${month}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { start, next };
}

function ExpensesPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [items, setItems] = useState<Expense[]>([]);
  const [editing, setEditing] = useState<Expense | "new" | null>(null);

  const load = useCallback(async () => {
    const { start, next } = monthRange(month);
    const { data } = await supabase
      .from("expenses")
      .select("*")
      .gte("expense_date", start)
      .lt("expense_date", next)
      .order("expense_date", { ascending: false });
    setItems((data as Expense[]) ?? []);
  }, [month]);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return;
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", uid)
        .eq("role", "admin");
      if (!active) return;
      if (!roles || roles.length === 0) {
        navigate({ to: "/my-flat", replace: true });
        return;
      }
      await load();
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [load, navigate]);

  if (!ready) return <main className="p-10 text-muted-foreground">Loading expenses…</main>;

  const total = items.reduce((s, e) => s + Number(e.amount), 0);

  return (
    <main className="min-h-screen px-4 py-8 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>Committee only</Eyebrow>
            <h1 className="font-display text-4xl font-bold tracking-tight">Monthly expenses</h1>
          </div>
          <div className="flex gap-2">
            <ClayButton onClick={() => setEditing("new")}>Add expense</ClayButton>
            <Link to="/dashboard">
              <QuietButton>Back to dashboard</QuietButton>
            </Link>
          </div>
        </header>

        <div className="mt-6 flex flex-wrap items-end gap-4">
          <div className="w-56">
            <Field
              label="Month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          <div className="w-64">
            <Tile label="Total expenses this month" value={rupees(total)} tone="clay" />
          </div>
        </div>

        <Panel className="mt-6 overflow-hidden p-0 md:p-0">
          <div className="divide-y divide-border">
            {items.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">
                No expenses for this month yet.
              </p>
            ) : null}
            {items.map((e) => (
              <div
                key={e.id}
                className="grid grid-cols-1 items-center gap-2 px-5 py-4 md:grid-cols-[110px_1fr_auto_auto]"
              >
                <p className="text-sm text-muted-foreground">{shortDate(e.expense_date)}</p>
                <div>
                  <p className="font-semibold">
                    {e.category}
                    {e.description ? ` · ${e.description}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {e.method === "online" ? "Online" : "Cash"}
                    {e.paid_by ? ` · Paid by ${e.paid_by}` : ""}
                    {e.notes ? ` · ${e.notes}` : ""}
                  </p>
                </div>
                <p className="font-mono text-sm">{rupees(e.amount)}</p>
                <div className="flex gap-2 md:justify-end">
                  <QuietButton onClick={() => setEditing(e)}>Edit</QuietButton>
                  <QuietButton
                    onClick={async () => {
                      if (!confirm("Delete this expense?")) return;
                      await supabase.from("expenses").delete().eq("id", e.id);
                      await load();
                    }}
                  >
                    Delete
                  </QuietButton>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      {editing ? (
        <ExpenseForm
          expense={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : null}
    </main>
  );
}

function ExpenseForm({
  expense,
  onClose,
  onSaved,
}: {
  expense?: Expense | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [date, setDate] = useState(expense?.expense_date ?? new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState(expense?.category ?? "");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? "");
  const [method, setMethod] = useState(expense?.method ?? "cash");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = {
      expense_date: date,
      category: category.trim(),
      description: description.trim(),
      amount: Number(amount),
      paid_by: paidBy.trim(),
      method,
      notes: notes.trim() || null,
    };
    let err;
    if (expense) {
      ({ error: err } = await supabase.from("expenses").update(values).eq("id", expense.id));
    } else {
      const { data: s } = await supabase.auth.getSession();
      ({ error: err } = await supabase
        .from("expenses")
        .insert({ ...values, recorded_by: s.session?.user.id ?? null }));
    }
    setBusy(false);
    if (err) {
      setError("Could not save. Please check the details and try again.");
      return;
    }
    await onSaved();
  }

  return (
    <Modal title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Expense date" type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
        <Field
          label="Category"
          value={category}
          required
          placeholder="e.g. Electricity, Security, Cleaning"
          onChange={(e) => setCategory(e.target.value)}
        />
        <Field label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
        <Field
          label="Amount"
          type="number"
          min={1}
          step="1"
          value={amount}
          required
          onChange={(e) => setAmount(e.target.value)}
        />
        <Field label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)} />
        <div>
          <p className="mb-2 text-sm font-medium">Payment method</p>
          <div className="flex gap-2">
            {["cash", "online"].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-full border px-4 py-2 text-sm ${
                  method === m
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card"
                }`}
              >
                {m === "cash" ? "Cash" : "Online"}
              </button>
            ))}
          </div>
        </div>
        <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save expense"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}
