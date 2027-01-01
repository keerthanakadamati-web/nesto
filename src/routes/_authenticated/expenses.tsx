import { PageLoader } from "@/components/page-loader";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import {
  ClayButton,
  Eyebrow,
  Field,
  Modal,
  Notice,
  PageHero,
  Panel,
  PrimaryButton,
  QuietButton,
  Tile,
} from "@/components/app-ui";
import { addDoc, collection, doc, getDoc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fyLabel, fyMonths, fyStartOf, monthName, rupees, shortDate } from "@/lib/format";
import { clampAccountingMonth, MIN_ACCOUNTING_FY, MIN_ACCOUNTING_MONTH, societyDate } from "@/lib/accounting-date";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { backupAndDelete } from "@/lib/recycle-bin";
import { canAddExpenses, isCommittee } from "@/lib/permissions";
import { saveAdministrativeChange } from "@/lib/approval";
import { RecurringExpensesSection } from "@/components/recurring-expenses";
import { DocumentPreviewModal } from "@/components/document-preview-modal";
import { useBillingRates } from "@/lib/use-billing-rates";
import { rateForMonth } from "@/lib/billing-config";

export const Route = createFileRoute("/_authenticated/expenses")({
  head: () => ({
    meta: [
      { title: "Monthly expenses — SadanCloud" },
      { name: "description", content: "Add, edit and review the society's monthly expenses." },
      { property: "og:title", content: "Monthly expenses — SadanCloud" },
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
  expense_month: string | null;
};

export function monthRange(month: string) {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const start = `${month}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { start, next };
}

function ExpensesPage() {
  const navigate = useNavigate();
  const { role, societyId } = useSessionRole();
  const writable = canAddExpenses(role);
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const currentMonth = clampAccountingMonth(societyDate().slice(0, 7));
  const [fy, setFy] = useState(Math.max(MIN_ACCOUNTING_FY, fyStartOf()));
  const [month, setMonth] = useState(currentMonth);
  const rates = useBillingRates();
  const fyMonth = rateForMonth(rates, month).fy_start_month;
  const currentFy = Math.max(MIN_ACCOUNTING_FY, fyStartOf(new Date(), fyMonth));
  const [minFy, setMinFy] = useState(currentFy);
  useEffect(() => {
    let active = true;
    if (!societyId) { setMinFy(currentFy); return; }
    getDoc(doc(getFirebaseFirestore(), "societies", societyId))
      .then((snap) => {
        if (!active) return;
        const createdAt = snap.exists() && typeof snap.data()["created_at"] === "string" ? snap.data()["created_at"] : null;
        const parsed = createdAt ? new Date(createdAt) : null;
        const onboardFy = parsed && !Number.isNaN(parsed.getTime()) ? fyStartOf(parsed, fyMonth) : currentFy;
        setMinFy(Math.max(MIN_ACCOUNTING_FY, Math.min(onboardFy, currentFy)));
      })
      .catch(() => { if (active) setMinFy(currentFy); });
    return () => { active = false; };
  }, [societyId, fyMonth, currentFy]);
  useEffect(() => { setFy(fyStartOf(new Date(`${month}-01T12:00:00`), fyMonth)); }, [fyMonth, month]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [all, setAll] = useState<Expense[]>([]);
  const [pendingProposals, setPendingProposals] = useState<{ id: string; action: string; category: string; description: string; amount: number; expense_date: string; submitted_at: string }[]>([]);
  const [editing, setEditing] = useState<Expense | "new" | null>(null);

  const load = useCallback(async () => {
    const db = getFirebaseFirestore();
    const user = await getFirebaseUser();
    const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
    if (!societyId) { setAll([]); setPendingProposals([]); return; }
    const monthsSet = new Set(fyMonths(fy, fyMonth));
    const [snap, propSnap] = await Promise.all([
      getDocs(query(collection(db, "expenses"), where("society_id", "==", societyId))),
      getDocs(query(collection(db, "change_proposals"), where("society_id", "==", societyId))).catch(() => null),
    ]);
    const rows = snap.docs
      .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => ({ id: d.id, ...d.data() }) as unknown as Expense)
      .filter((e) => e.expense_month && monthsSet.has(e.expense_month))
      .sort((a, b) => String(b.expense_date ?? "").localeCompare(String(a.expense_date ?? "")));
    const pendingList = (propSnap?.docs ?? [])
      .filter((d) => d.data()["module"] === "expenses" && d.data()["status"] === "pending" && belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => {
        const data = d.data();
        const vals = (data["proposed_values"] && typeof data["proposed_values"] === "object" ? data["proposed_values"] : {}) as Record<string, unknown>;
        return {
          id: d.id,
          action: String(data["action"] ?? "create"),
          category: String(vals["category"] ?? "Expense"),
          description: String(vals["description"] ?? ""),
          amount: Number(vals["amount"] ?? 0),
          expense_date: String(vals["expense_date"] ?? ""),
          submitted_at: String(data["submitted_at"] ?? ""),
        };
      })
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
    setAll(rows);
    setPendingProposals(pendingList);
  }, [fy, fyMonth]);

  useEffect(() => {
    let active = true;
    (async () => {
      const user = await getFirebaseUser();
      const uid = user?.uid;
      if (!uid) return;
      const { role: fetchedRole } = await fetchUserRole(uid);
      if (!active) return;
      if (!isCommittee(fetchedRole)) {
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

  if (!ready) return <PageLoader title="Loading Expenses…" subtitle="Fetching society vouchers and receipts" />;

  const months = fyMonths(fy, fyMonth);
  const monthTotal = (m: string) =>
    all.filter((e) => e.expense_month === m).reduce((s, e) => s + Number(e.amount), 0);
  const yearTotal = all.reduce((s, e) => s + Number(e.amount), 0);
  const items = all.filter((e) => e.expense_month === month && (categoryFilter === "all" || e.category === categoryFilter));

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <PageHero
          eyebrow="Finances"
          title="Monthly Expenses"
          subtitle={`${monthName(month)} · Society spending & recurring bills`}
          actions={
            <Button
              type="button"
              size="sm"
              disabled={!writable}
              onClick={() => setEditing("new")}
              className="rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
            >
              + Add expense
            </Button>
          }
        />
        {message ? <Notice tone="ok">{message}</Notice> : null}

        <RecurringExpensesSection month={month} role={role} onChanged={load} />

        {pendingProposals.length > 0 ? (
          <Panel className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Eyebrow>Waiting for President approval</Eyebrow>
                <p className="text-sm text-muted-foreground">Submitted expense requests appear in live totals once approved by the President.</p>
              </div>
              <Link to="/approvals" className="text-sm font-semibold text-primary hover:underline">
                View in Approvals
              </Link>
            </div>
            <div className="mt-3 divide-y divide-border">
              {pendingProposals.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-semibold">
                      {p.category}{p.description ? ` · ${p.description}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.action === "delete" ? "Deletion request" : shortDate(p.expense_date)} · Pending approval from President
                    </p>
                  </div>
                  <span className="rounded-full border border-sidebar-border bg-sidebar-accent px-3 py-1 font-mono text-xs font-semibold text-sidebar-accent-foreground">
                    {rupees(p.amount)} · Waiting for approval
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Field
            label="Month and year"
            type="month"
            min={MIN_ACCOUNTING_MONTH}
            max={currentMonth}
            value={month}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              setMonth(clampAccountingMonth(v, currentMonth));
            }}
          />
          <label className="text-sm font-medium text-muted-foreground">Category<select className="ml-2 rounded-xl border border-input bg-muted px-3 py-2 text-foreground" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option value="all">All categories</option>{[...new Set(all.map((e) => e.category))].sort().map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <QuietButton disabled={fy <= minFy} onClick={() => { const next = Math.max(minFy, fy - 1); setFy(next); setMonth(fyMonths(next, rateForMonth(rates, `${next}-12`).fy_start_month)[0] ?? ""); }}>‹ Previous year</QuietButton>
          <p className="font-display text-xl font-semibold">{fyLabel(fy)}</p>
          <QuietButton disabled={fy >= currentFy} onClick={() => { const next = Math.min(currentFy, fy + 1); setFy(next); setMonth(fyMonths(next, rateForMonth(rates, `${next}-12`).fy_start_month)[0] ?? ""); }}>Next year ›</QuietButton>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3">
          <Tile label={`Total expenses ${fyLabel(fy)}`} value={rupees(yearTotal)} tone="clay" />
          <Tile label={`Total for ${monthName(month)}`} value={rupees(items.reduce((sum, e) => sum + Number(e.amount), 0))} />
        </div>

        <Panel className="mt-6">
          <Eyebrow>Month-wise totals</Eyebrow>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {months.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMonth(m)}
                className={`rounded-xl border px-3 py-2 text-left text-sm ${
                  month === m ? "border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground" : "border-border bg-card"
                }`}
              >
                <span className="block font-medium">{monthName(m)}</span>
                <span className="font-mono">{rupees(monthTotal(m))}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="mt-6 overflow-hidden p-0 md:p-0">
          <p className="border-b border-border px-5 py-4 font-display text-lg font-semibold">
            {monthName(month)}
          </p>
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
                  <ExpenseBills expenseId={e.id} compact />
                  <QuietButton disabled={!writable} onClick={() => setEditing(e)}>Edit</QuietButton>
                  <QuietButton
                    disabled={!writable}
                    onClick={async () => {
                      if (!confirm("Delete this expense?")) return;
                      const result = await saveAdministrativeChange(
                        { module: "expenses", action: "delete", key: e.id, values: {} },
                        async () => {
                          await backupAndDelete({ societyId: null, collectionName: "expenses", docId: e.id, useSocietySubcol: false, label: `${e.category} · ${e.description}` });
                          return { error: null };
                        },
                      );
                      setMessage(result.error?.message ?? (result.pending ? "Deletion sent to the President for approval." : "Expense deleted."));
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
          defaultMonth={month}
          onClose={() => setEditing(null)}
          onSaved={async (pending) => {
            setEditing(null);
            setMessage(pending ? "Expense submitted for President approval." : "Expense saved.");
            await load();
          }}
        />
      ) : null}
    </main>
  );
}

function ExpenseForm({
  expense,
  defaultMonth,
  onClose,
  onSaved,
}: {
  expense?: Expense | undefined;
  defaultMonth: string;
  onClose: () => void;
  onSaved: (pending?: boolean) => Promise<void>;
}) {
  const [date, setDate] = useState(expense?.expense_date ?? new Date().toISOString().slice(0, 10));
  const [expMonth, setExpMonth] = useState(expense?.expense_month ?? defaultMonth);
  const [category, setCategory] = useState(expense?.category ?? "");
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? "");
  const [method, setMethod] = useState(expense?.method ?? "cash");
  const [notes, setNotes] = useState(expense?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [bill, setBill] = useState<File | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = {
      expense_date: date,
      expense_month: expMonth,
      category: category.trim(),
      description: description.trim(),
      amount: Number(amount),
      paid_by: paidBy.trim(),
      method,
      notes: notes.trim() || null,
    };
    const user = await getFirebaseUser();
    if (bill && bill.size > 5 * 1024 * 1024) {
      setBusy(false);
      setError("Bill file is larger than 5 MB.");
      return;
    }
    let savedId: string | null = expense?.id ?? null;
    const { error: err, pending } = await saveAdministrativeChange({ module: "expenses", action: expense ? "update" : "create", key: expense?.id, values }, async () => {
      const db = getFirebaseFirestore();
      const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
      if (expense) {
        await updateDoc(doc(db, "expenses", expense.id), { ...values, updated_at: new Date().toISOString() });
        return { error: null };
      }
      const ref = await addDoc(collection(db, "expenses"), { ...values, ...(societyId ? { society_id: societyId } : {}), recorded_by: user?.uid ?? null, created_at: new Date().toISOString() });
      savedId = ref.id;
      return { error: null };
    });
    if (err) {
      setBusy(false);
      setError("Could not save. Please check the details and try again.");
      return;
    }
    if (bill && savedId && (!pending || expense)) {
      const { societyId: billSoc } = user ? await fetchUserRole(user.uid) : { societyId: null };
      const uploadError = await uploadExpenseBill(savedId, bill, billSoc);
      if (uploadError) {
        setBusy(false);
        setError(`Expense saved, but the bill was not attached: ${uploadError}`);
        return;
      }
    }
    setBusy(false);
    if (bill && pending && !expense) alert("Expense sent for approval. You can attach the bill from Edit after it is approved.");
    await onSaved(pending);
  }

  return (
    <Modal title={expense ? "Edit expense" : "Add expense"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Expense date" type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
        <Field
          label="Month"
          type="month"
          value={expMonth}
          required
          hint="The month this expense belongs to."
          onChange={(e) => setExpMonth(e.target.value)}
        />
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
                    ? "border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground"
                    : "border-border bg-card"
                }`}
              >
                {m === "cash" ? "Cash" : "Online"}
              </button>
            ))}
          </div>
        </div>
        <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div>
          <label className="mb-2 block text-sm font-medium" htmlFor="expense-bill">Bill (optional)</label>
          <input id="expense-bill" type="file" accept="application/pdf,image/jpeg,image/png" className="block w-full text-sm" onChange={(e) => setBill(e.target.files?.[0] ?? null)} />
          <p className="mt-1 text-xs text-muted-foreground">PDF, JPG or PNG, up to 5 MB.</p>
          {expense ? <div className="mt-2"><ExpenseBills expenseId={expense.id} /></div> : null}
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save expense"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

async function uploadExpenseBill(expenseId: string, file: File, societyId?: string | null): Promise<string> {
  try {
    const { getDownloadURL, getStorage, ref, uploadBytes } = await import("firebase/storage");
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = societyId
      ? `societies/${societyId}/expense-documents/${expenseId}/${crypto.randomUUID()}-${safe}`
      : `expense-documents/${expenseId}/${crypto.randomUUID()}-${safe}`;
    const storageRef = ref(getStorage(), path);
    const contentType = file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "application/octet-stream");
    await uploadBytes(storageRef, file, { contentType });
    const url = await getDownloadURL(storageRef);
    await addDoc(collection(getFirebaseFirestore(), "expense_attachments"), {
      ...(societyId ? { society_id: societyId } : {}),
      expense_id: expenseId,
      file_path: url,
      file_name: file.name,
      file_size: file.size,
      created_at: new Date().toISOString(),
    });
    return "";
  } catch {
    return "Could not upload the bill.";
  }
}

function ExpenseBills({ expenseId, compact }: { expenseId: string; compact?: boolean }) {
  const { societyId } = useSessionRole();
  const [items, setItems] = useState<{ id: string; file_name: string; file_path: string }[]>([]);
  const [preview, setPreview] = useState<{ title: string; url: string; fileName?: string } | null>(null);
  useEffect(() => {
    let active = true;
    if (!societyId) { setItems([]); return; }
    const db = getFirebaseFirestore();
    getDocs(query(collection(db, "expense_attachments"), where("society_id", "==", societyId)))
      .then((snap) => {
        if (!active) return;
        setItems(
          snap.docs
            .filter((d) => String(d.data()["expense_id"] ?? "") === expenseId)
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                file_name: String(data["file_name"] ?? "Bill"),
                file_path: String(data["file_path"] ?? ""),
              };
            }),
        );
      })
      .catch(() => { if (active) setItems([]); });
    return () => { active = false; };
  }, [expenseId, societyId]);
  if (!items.length) return compact ? null : <p className="text-xs text-muted-foreground">No bill attached yet.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((a, i) => (
        <QuietButton key={a.id} type="button" title={a.file_name} onClick={() => setPreview({ title: a.file_name, url: a.file_path, fileName: a.file_name })}>
          {compact ? (items.length > 1 ? `View bill ${i + 1}` : "View bill") : `View ${a.file_name}`}
        </QuietButton>
      ))}
      <DocumentPreviewModal file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
