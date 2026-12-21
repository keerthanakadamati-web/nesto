import { useCallback, useEffect, useMemo, useState } from "react";
import { addDoc, collection, deleteDoc, doc, getDocs, updateDoc } from "firebase/firestore";
import { ArrowDownLeft, ArrowUpRight, Building2, IndianRupee, Pencil, Plus, Trash2, Wallet } from "lucide-react";

import { Field, Modal, Notice } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { rupees, shortDate } from "@/lib/format";
import { useSessionRole } from "@/lib/session";

type SocietySummary = {
  id: string;
  code: string;
  name: string;
};

type AdminExpense = {
  id: string;
  title: string;
  category: string;
  amount: number;
  incurred_on: string;
  notes: string;
  created_at: string;
};

type AdminClientReceipt = {
  id: string;
  society_id: string;
  society_name: string;
  society_code: string;
  client_name: string;
  amount: number;
  received_on: string;
  payment_mode: string;
  notes: string;
  created_at: string;
};

const EXPENSE_CATEGORIES = [
  "Development",
  "Domain & Hosting",
  "Cloud / Firebase",
  "Tools & APIs",
  "Marketing",
  "Other",
] as const;

const PAYMENT_MODES = ["UPI", "Bank Transfer", "Cash", "Card", "Other"] as const;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Admin-only Financials & Billing section: app expenses, client payments, and per-society totals. */
export function AdminFinancials() {
  const { role } = useSessionRole();
  const [tab, setTab] = useState<"receipts" | "expenses">("receipts");
  const [societies, setSocieties] = useState<SocietySummary[]>([]);
  const [expenses, setExpenses] = useState<AdminExpense[]>([]);
  const [receipts, setReceipts] = useState<AdminClientReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [expenseModal, setExpenseModal] = useState<AdminExpense | "new" | null>(null);
  const [receiptModal, setReceiptModal] = useState<{ item: AdminClientReceipt | "new"; defaultSocietyId?: string } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const db = getFirebaseFirestore();
      const [socSnap, expSnap, recSnap] = await Promise.all([
        getDocs(collection(db, "societies")),
        getDocs(collection(db, "admin_expenses")),
        getDocs(collection(db, "admin_client_receipts")),
      ]);

      const socList: SocietySummary[] = socSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            code: String(data["code"] ?? ""),
            name: String(data["name"] ?? ""),
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code));

      const expList: AdminExpense[] = expSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data["title"] ?? ""),
            category: String(data["category"] ?? "Other"),
            amount: Number(data["amount"] ?? 0),
            incurred_on: String(data["incurred_on"] ?? ""),
            notes: String(data["notes"] ?? ""),
            created_at: String(data["created_at"] ?? ""),
          };
        })
        .sort((a, b) => b.incurred_on.localeCompare(a.incurred_on) || b.created_at.localeCompare(a.created_at));

      const recList: AdminClientReceipt[] = recSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            society_id: String(data["society_id"] ?? ""),
            society_name: String(data["society_name"] ?? ""),
            society_code: String(data["society_code"] ?? ""),
            client_name: String(data["client_name"] ?? ""),
            amount: Number(data["amount"] ?? 0),
            received_on: String(data["received_on"] ?? ""),
            payment_mode: String(data["payment_mode"] ?? "UPI"),
            notes: String(data["notes"] ?? ""),
            created_at: String(data["created_at"] ?? ""),
          };
        })
        .sort((a, b) => b.received_on.localeCompare(a.received_on) || b.created_at.localeCompare(a.created_at));

      setSocieties(socList);
      setExpenses(expList);
      setReceipts(recList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load financials.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (role === "admin") void load();
  }, [role, load]);

  const totalReceived = useMemo(() => receipts.reduce((sum, r) => sum + (Number.isFinite(r.amount) ? r.amount : 0), 0), [receipts]);
  const totalExpenses = useMemo(() => expenses.reduce((sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0), 0), [expenses]);
  const netBalance = totalReceived - totalExpenses;

  const societyTotals = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string; total: number; count: number; lastDate: string }>();
    for (const s of societies) {
      map.set(s.id, { id: s.id, code: s.code, name: s.name, total: 0, count: 0, lastDate: "" });
    }
    for (const r of receipts) {
      const existing = map.get(r.society_id) ?? {
        id: r.society_id,
        code: r.society_code || "—",
        name: r.society_name || "Unassigned Society",
        total: 0,
        count: 0,
        lastDate: "",
      };
      existing.total += Number.isFinite(r.amount) ? r.amount : 0;
      existing.count += 1;
      if (!existing.lastDate || r.received_on > existing.lastDate) existing.lastDate = r.received_on;
      map.set(r.society_id, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
  }, [societies, receipts]);

  async function removeExpense(id: string) {
    if (!window.confirm("Delete this expense record?")) return;
    try {
      await deleteDoc(doc(getFirebaseFirestore(), "admin_expenses", id));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete expense.");
    }
  }

  async function removeReceipt(id: string) {
    if (!window.confirm("Delete this client payment record?")) return;
    try {
      await deleteDoc(doc(getFirebaseFirestore(), "admin_client_receipts", id));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete receipt.");
    }
  }

  if (role !== "admin") return null;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#13234a] sm:text-xl">
            <span className="flex size-8 items-center justify-center rounded-xl bg-sky-50 text-[#13234a]">
              <Wallet className="h-4 w-4" />
            </span>
            Financials &amp; Billing
          </h2>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Track app creation &amp; running expenses, client payments received, and totals per society.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="rounded-xl bg-[#13234a] text-white hover:bg-[#193168]"
            onClick={() => setReceiptModal({ item: "new" })}
          >
            <Plus className="h-4 w-4" />
            Record client payment
          </Button>
          <Button
            variant="outline"
            className="rounded-xl border-slate-300"
            onClick={() => setExpenseModal("new")}
          >
            <Plus className="h-4 w-4" />
            Record app expense
          </Button>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-3 md:gap-4">
        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-emerald-500 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
            Total received from clients
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-700 sm:text-3xl">{loading ? "…" : rupees(totalReceived)}</p>
          <p className="mt-0.5 text-xs text-slate-500">{receipts.length} payment{receipts.length === 1 ? "" : "s"} recorded</p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-amber-500 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <ArrowUpRight className="h-4 w-4 text-amber-600" />
            Total app expenses
          </div>
          <p className="mt-2 text-2xl font-extrabold text-amber-700 sm:text-3xl">{loading ? "…" : rupees(totalExpenses)}</p>
          <p className="mt-0.5 text-xs text-slate-500">{expenses.length} expense{expenses.length === 1 ? "" : "s"} recorded</p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-[#13234a] bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            <IndianRupee className="h-4 w-4 text-[#13234a]" />
            Net balance
          </div>
          <p className={`mt-2 text-2xl font-extrabold sm:text-3xl ${netBalance >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
            {loading ? "…" : rupees(netBalance)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">{netBalance >= 0 ? "Surplus over app costs" : "Net cost invested"}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-[#13234a]">
              <Building2 className="h-4 w-4 text-sky-600" />
              Total received from each society
            </h3>
            <p className="text-xs text-slate-500">Cumulative client payments grouped by society.</p>
          </div>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading society totals…</p>
        ) : societyTotals.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No societies registered yet.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {societyTotals.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-[#13234a] px-2 py-0.5 text-[11px] font-extrabold uppercase text-white">
                      {s.code || "—"}
                    </span>
                    <p className="truncate text-sm font-bold text-slate-900">{s.name}</p>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {s.count} payment{s.count === 1 ? "" : "s"}
                    {s.lastDate ? ` · Last: ${shortDate(s.lastDate)}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-base font-extrabold text-[#13234a]">{rupees(s.total)}</p>
                  <button
                    type="button"
                    onClick={() => setReceiptModal({ item: "new", defaultSocietyId: s.id })}
                    className="text-xs font-bold text-sky-700 hover:underline"
                  >
                    + Add payment
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("receipts")}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold transition sm:text-sm ${
                tab === "receipts"
                  ? "bg-[#13234a] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Client Payments ({receipts.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("expenses")}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold transition sm:text-sm ${
                tab === "expenses"
                  ? "bg-[#13234a] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              App Expenses ({expenses.length})
            </button>
          </div>
        </div>

        {tab === "receipts" ? (
          loading ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading client payments…</p>
          ) : receipts.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No client payments recorded yet. Click “Record client payment” to add one.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Society</th>
                    <th className="py-2 pr-3">Client / Payer</th>
                    <th className="py-2 pr-3">Mode &amp; Notes</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((r) => (
                    <tr key={r.id} className="border-b border-border/60 last:border-0">
                      <td className="whitespace-nowrap py-3 pr-3 text-muted-foreground">{shortDate(r.received_on)}</td>
                      <td className="py-3 pr-3 font-medium">
                        {r.society_code ? <span className="mr-1.5 rounded border border-sidebar-border bg-sidebar-accent px-1.5 py-0.5 text-[11px] font-bold uppercase text-sidebar-accent-foreground">{r.society_code}</span> : null}
                        {r.society_name || "—"}
                      </td>
                      <td className="py-3 pr-3">{r.client_name || "—"}</td>
                      <td className="py-3 pr-3 text-muted-foreground">
                        <span className="font-medium text-foreground">{r.payment_mode}</span>
                        {r.notes ? ` · ${r.notes}` : ""}
                      </td>
                      <td className="whitespace-nowrap py-3 pr-3 text-right font-semibold text-sage-deep">{rupees(r.amount)}</td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setReceiptModal({ item: r })}
                          aria-label="Edit payment"
                          className="mr-2 inline-flex rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeReceipt(r.id)}
                          aria-label="Delete payment"
                          className="inline-flex rounded p-1 text-muted-foreground hover:bg-clay hover:text-clay-deep"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : loading ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading app expenses…</p>
        ) : expenses.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No app expenses recorded yet. Click “Record app expense” to add creation or running costs.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id} className="border-b border-border/60 last:border-0">
                    <td className="whitespace-nowrap py-3 pr-3 text-muted-foreground">{shortDate(e.incurred_on)}</td>
                    <td className="py-3 pr-3">
                      <span className="rounded-md border border-sidebar-border bg-sidebar-accent px-2 py-0.5 text-xs font-medium text-sidebar-accent-foreground">
                        {e.category}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-medium">{e.title}</p>
                      {e.notes ? <p className="text-xs text-muted-foreground">{e.notes}</p> : null}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-3 text-right font-semibold text-clay-deep">{rupees(e.amount)}</td>
                    <td className="whitespace-nowrap py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setExpenseModal(e)}
                        aria-label="Edit expense"
                        className="mr-2 inline-flex rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeExpense(e.id)}
                        aria-label="Delete expense"
                        className="inline-flex rounded p-1 text-muted-foreground hover:bg-clay hover:text-clay-deep"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {receiptModal && (
        <ClientReceiptModal
          item={receiptModal.item}
          defaultSocietyId={receiptModal.defaultSocietyId}
          societies={societies}
          onClose={() => setReceiptModal(null)}
          onSaved={() => {
            setReceiptModal(null);
            void load();
          }}
        />
      )}

      {expenseModal && (
        <AppExpenseModal
          item={expenseModal}
          onClose={() => setExpenseModal(null)}
          onSaved={() => {
            setExpenseModal(null);
            void load();
          }}
        />
      )}
    </section>
  );
}

function ClientReceiptModal({
  item,
  defaultSocietyId,
  societies,
  onClose,
  onSaved,
}: {
  item: AdminClientReceipt | "new";
  defaultSocietyId?: string | undefined;
  societies: SocietySummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = item === "new";
  const initialSocId = isNew ? (defaultSocietyId ?? societies[0]?.id ?? "") : item.society_id;
  const [societyId, setSocietyId] = useState(initialSocId);
  const [clientName, setClientName] = useState(isNew ? "" : item.client_name);
  const [amount, setAmount] = useState(isNew ? "" : String(item.amount));
  const [receivedOn, setReceivedOn] = useState(isNew ? todayIso() : item.received_on);
  const [paymentMode, setPaymentMode] = useState(isNew ? "UPI" : item.payment_mode);
  const [notes, setNotes] = useState(isNew ? "" : item.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid amount greater than 0.");
      return;
    }
    const soc = societies.find((s) => s.id === societyId);
    setSaving(true);
    setError("");
    try {
      const db = getFirebaseFirestore();
      const payload = {
        society_id: societyId,
        society_name: soc?.name ?? (isNew ? "" : item.society_name),
        society_code: soc?.code ?? (isNew ? "" : item.society_code),
        client_name: clientName.trim(),
        amount: numericAmount,
        received_on: receivedOn,
        payment_mode: paymentMode,
        notes: notes.trim(),
      };
      if (isNew) {
        await addDoc(collection(db, "admin_client_receipts"), {
          ...payload,
          created_at: new Date().toISOString(),
        });
      } else {
        await updateDoc(doc(db, "admin_client_receipts", item.id), payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={isNew ? "Record client payment" : "Edit client payment"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-foreground">Society</span>
          <select
            value={societyId}
            onChange={(e) => setSocietyId(e.target.value)}
            required
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
          >
            {societies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code ? `[${s.code.toUpperCase()}] ` : ""}{s.name}
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Client / payer name"
          value={clientName}
          required
          placeholder="e.g. Labanya Enclave Committee / President"
          onChange={(e) => setClientName(e.target.value)}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Amount (₹)"
            type="number"
            min="1"
            step="any"
            value={amount}
            required
            onChange={(e) => setAmount(e.target.value)}
          />
          <Field
            label="Received date"
            type="date"
            value={receivedOn}
            required
            onChange={(e) => setReceivedOn(e.target.value)}
          />
        </div>
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-foreground">Payment mode</span>
          <select
            value={paymentMode}
            onChange={(e) => setPaymentMode(e.target.value)}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
          >
            {PAYMENT_MODES.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </label>
        <Field
          label="Notes / reference (optional)"
          value={notes}
          placeholder="e.g. Annual subscription, onboarding fee, UTR…"
          onChange={(e) => setNotes(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save payment"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function AppExpenseModal({
  item,
  onClose,
  onSaved,
}: {
  item: AdminExpense | "new";
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = item === "new";
  const [title, setTitle] = useState(isNew ? "" : item.title);
  const [category, setCategory] = useState(isNew ? "Development" : item.category);
  const [amount, setAmount] = useState(isNew ? "" : String(item.amount));
  const [incurredOn, setIncurredOn] = useState(isNew ? todayIso() : item.incurred_on);
  const [notes, setNotes] = useState(isNew ? "" : item.notes);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid amount greater than 0.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const db = getFirebaseFirestore();
      const payload = {
        title: title.trim(),
        category,
        amount: numericAmount,
        incurred_on: incurredOn,
        notes: notes.trim(),
      };
      if (isNew) {
        await addDoc(collection(db, "admin_expenses"), {
          ...payload,
          created_at: new Date().toISOString(),
        });
      } else {
        await updateDoc(doc(db, "admin_expenses", item.id), payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save expense.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={isNew ? "Record app expense" : "Edit app expense"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {error && <Notice tone="error">{error}</Notice>}
        <Field
          label="Expense title"
          value={title}
          required
          placeholder="e.g. Domain sadan.cloud, Cloudflare Workers, Firebase Blaze"
          onChange={(e) => setTitle(e.target.value)}
        />
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-foreground">Category</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Amount (₹)"
            type="number"
            min="1"
            step="any"
            value={amount}
            required
            onChange={(e) => setAmount(e.target.value)}
          />
          <Field
            label="Date"
            type="date"
            value={incurredOn}
            required
            onChange={(e) => setIncurredOn(e.target.value)}
          />
        </div>
        <Field
          label="Notes (optional)"
          value={notes}
          placeholder="Invoice ID, vendor, billing period…"
          onChange={(e) => setNotes(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save expense"}</Button>
        </div>
      </form>
    </Modal>
  );
}
