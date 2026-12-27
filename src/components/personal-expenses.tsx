import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, LockKeyhole, Pencil, Plus, Repeat, Sparkles, Trash2 } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { Eyebrow, Field, Modal, Notice, PageHero, Panel, PrimaryButton, Tile } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/confirm-dialog";
import { PageLoader } from "@/components/page-loader";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { clampAccountingMonth, MIN_ACCOUNTING_MONTH, societyDate } from "@/lib/accounting-date";
import { monthName, rupees, shortDate } from "@/lib/format";
import { downloadReport } from "@/lib/report-downloads";
import { safeLocalGet, safeLocalSet } from "@/lib/safe-storage";
import { useSessionRole } from "@/lib/session";
import { useActiveSocietySlug } from "@/lib/society-url";
import {
  buildDemoPersonalExpenses,
  DEMO_MONTHLY_BUDGET,
  PERSONAL_EXPENSE_CATEGORIES,
  personalExpensesCsv,
  recurringCarryOverCandidates,
  shiftMonth,
  summarizePersonalMonth,
  type PersonalExpense,
  type PersonalExpenseMode,
} from "@/lib/personal-expenses";

const CATEGORY_COLORS: Record<string, string> = {
  "Maid & Cook": "#1e3a5f",
  "Groceries": "#2a9d8f",
  "Utilities & Bills": "#e76f51",
  "Internet & Mobile": "#457b9d",
  "Transport": "#e9c46a",
  "Milk & Veg": "#52b788",
  "Medical": "#d62828",
  "Flat Repairs": "#8338ec",
  "Other": "#6c757d",
};

const FALLBACK_COLORS = ["#1e3a5f", "#2a9d8f", "#e76f51", "#457b9d", "#e9c46a", "#52b788", "#d62828", "#8338ec", "#6c757d"];

function categoryColor(category: string, idx: number): string {
  return CATEGORY_COLORS[category] ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!;
}

export function PersonalExpensesPage() {
  const { userId, societyId: roleSocietyId, loading, societyName } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const [slugSocietyId, setSlugSocietyId] = useState<string | null>(null);
  const societyId = roleSocietyId ?? slugSocietyId;
  const today = societyDate();
  const maxMonth = clampAccountingMonth(today.slice(0, 7));
  const [month, setMonth] = useState(maxMonth);
  const [items, setItems] = useState<PersonalExpense[]>([]);
  const [budget, setBudget] = useState<number | null>(null);
  const [budgetInput, setBudgetInput] = useState("");
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<PersonalExpense | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();

  // Quick-add state
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>(PERSONAL_EXPENSE_CATEGORIES[0]);
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<PersonalExpenseMode>("upi");
  const [note, setNote] = useState("");
  const [isRecurring, setIsRecurring] = useState(false);

  useEffect(() => {
    // Keep default date inside the viewed month when month switches
    if (date.slice(0, 7) !== month) {
      setDate(month === maxMonth ? today : `${month}-01`);
    }
  }, [month, maxMonth, today, date]);

  const load = useCallback(async () => {
    if (!userId) return;
    setError("");
    try {
      const db = getFirebaseFirestore();
      const budgetDocId = `${userId}_${month}`;
      const [expSnap, budgetSnap] = await Promise.all([
        getDocs(query(collection(db, "personal_expenses"), where("user_id", "==", userId))),
        getDoc(doc(db, "personal_expense_budgets", budgetDocId)).catch(() => null),
      ]);
      const rows: PersonalExpense[] = expSnap.docs
        .map((d) => {
          const data = d.data();
          const m = data["method"];
          return {
            id: d.id,
            user_id: String(data["user_id"] ?? ""),
            society_id: String(data["society_id"] ?? ""),
            expense_date: String(data["expense_date"] ?? ""),
            expense_month: String(data["expense_month"] ?? String(data["expense_date"] ?? "").slice(0, 7)),
            category: String(data["category"] ?? "Other"),
            amount: Number(data["amount"] ?? 0),
            method: m === "cash" || m === "card" ? m : "upi",
            note: typeof data["note"] === "string" ? data["note"] : null,
            is_recurring: Boolean(data["is_recurring"]),
            created_at: String(data["created_at"] ?? ""),
          };
        })
        .filter((r) => !societyId || !r.society_id || r.society_id === societyId);
      setItems(rows);
      const rawBudget = budgetSnap?.exists() ? Number(budgetSnap.data()["amount"] ?? 0) : 0;
      const resolvedBudget = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : null;
      setBudget(resolvedBudget);
      setBudgetInput(resolvedBudget ? String(resolvedBudget) : "");
    } catch {
      setError("Could not load your daily expenses. Please refresh and try again.");
    } finally {
      setReady(true);
    }
  }, [userId, societyId, month]);

  const seedDemoMonth = useCallback(
    async (targetUserId: string, targetSocietyId: string, targetMonth: string, showFeedback = true) => {
      const db = getFirebaseFirestore();
      const now = new Date().toISOString();
      const samples = buildDemoPersonalExpenses(targetMonth, today);
      await Promise.all([
        setDoc(doc(db, "personal_expense_budgets", `${targetUserId}_${targetMonth}`), {
          user_id: targetUserId,
          society_id: targetSocietyId,
          month: targetMonth,
          amount: DEMO_MONTHLY_BUDGET,
          updated_at: now,
        }),
        ...samples.map((s) =>
          setDoc(doc(db, "personal_expenses", `s0_demo_${targetUserId}_${targetMonth}_${s.key}`), {
            user_id: targetUserId,
            society_id: targetSocietyId,
            expense_month: targetMonth,
            expense_date: s.expense_date,
            category: s.category,
            amount: s.amount,
            method: s.method,
            note: s.note,
            is_recurring: s.is_recurring,
            created_at: now,
          }),
        ),
      ]);
      if (typeof window !== "undefined") {
        safeLocalSet(`s0-daily-seeded-${targetUserId}-${targetMonth}`, "1");
      }
      if (showFeedback) {
        setNotice(`Loaded ${rupees(DEMO_MONTHLY_BUDGET)} budget and ${samples.length} monthly sample expenses for ${monthName(targetMonth)}.`);
      }
    },
    [today],
  );

  useEffect(() => {
    if (!loading && userId) void load();
  }, [loading, userId, load]);

  useEffect(() => {
    if (roleSocietyId || !activeSlug) {
      setSlugSocietyId(null);
      return;
    }
    let active = true;
    void getDocs(query(collection(getFirebaseFirestore(), "societies"), where("slug", "==", activeSlug)))
      .then((snap) => {
        if (active) setSlugSocietyId(snap.docs[0]?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [roleSocietyId, activeSlug]);

  useEffect(() => {
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ month?: string }>).detail;
      if (detail?.month && detail.month >= MIN_ACCOUNTING_MONTH && detail.month <= maxMonth) {
        setMonth(detail.month);
      }
      if (!loading && userId) void load();
    };
    window.addEventListener("personal-expenses-changed", onChanged);
    return () => window.removeEventListener("personal-expenses-changed", onChanged);
  }, [loading, userId, load, maxMonth]);

  useEffect(() => {
    if (!ready || !userId || societyId !== "s0" || month !== maxMonth) return;
    if (budget !== null) return;
    const hasMonthItems = items.some((it) => (it.expense_month || it.expense_date.slice(0, 7)) === month);
    if (hasMonthItems) return;
    const marker = `s0-daily-seeded-${userId}-${month}`;
    if (typeof window !== "undefined" && safeLocalGet(marker)) return;
    let active = true;
    (async () => {
      try {
        await seedDemoMonth(userId, societyId, month, false);
        if (active) await load();
      } catch {
        // Ignore auto-seed failures; user can still use the manual button.
      }
    })();
    return () => {
      active = false;
    };
  }, [ready, userId, societyId, month, maxMonth, budget, items, seedDemoMonth, load]);

  const summary = useMemo(
    () => summarizePersonalMonth(items, month, budget, today),
    [items, month, budget, today],
  );
  const carryOver = useMemo(
    () => recurringCarryOverCandidates(items, month),
    [items, month],
  );

  async function addEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !societyId) return;
    setError("");
    setNotice("");
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Please enter an amount greater than 0.");
      return;
    }
    const cleanDate = date || today;
    const entryMonth = cleanDate.slice(0, 7);
    if (entryMonth < MIN_ACCOUNTING_MONTH || entryMonth > maxMonth) {
      setError(`Date must be between ${MIN_ACCOUNTING_MONTH}-01 and ${today}.`);
      return;
    }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await addDoc(collection(getFirebaseFirestore(), "personal_expenses"), {
        user_id: userId,
        society_id: societyId,
        expense_date: cleanDate,
        expense_month: entryMonth,
        category,
        amount: parsedAmount,
        method,
        note: note.trim() || null,
        is_recurring: isRecurring,
        created_at: now,
      });
      setAmount("");
      setNote("");
      setIsRecurring(false);
      setMonth(entryMonth);
      setNotice("Expense added to your personal tracker.");
      await load();
    } catch {
      setError("Could not save expense. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !societyId) return;
    const parsed = budgetInput.trim() ? Number(budgetInput) : 0;
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Enter a valid monthly budget.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await setDoc(doc(getFirebaseFirestore(), "personal_expense_budgets", `${userId}_${month}`), {
        user_id: userId,
        society_id: societyId,
        month,
        amount: parsed,
        updated_at: new Date().toISOString(),
      });
      setBudgetOpen(false);
      setNotice(parsed > 0 ? `Budget for ${monthName(month)} set to ${rupees(parsed)}.` : `Budget cleared for ${monthName(month)}.`);
      await load();
    } catch {
      setError("Could not save budget.");
    } finally {
      setBusy(false);
    }
  }

  async function repeatLastMonth() {
    if (!carryOver.length) return;
    setBusy(true);
    setError("");
    try {
      const db = getFirebaseFirestore();
      const now = new Date().toISOString();
      await Promise.all(
        carryOver.map((c) =>
          addDoc(collection(db, "personal_expenses"), {
            ...c,
            created_at: now,
          }),
        ),
      );
      setNotice(`Added ${carryOver.length} recurring household item${carryOver.length === 1 ? "" : "s"} for ${monthName(month)}.`);
      await load();
    } catch {
      setError("Could not copy recurring expenses.");
    } finally {
      setBusy(false);
    }
  }

  async function loadDemoSamples() {
    if (!userId || !societyId) return;
    setBusy(true);
    setError("");
    try {
      await seedDemoMonth(userId, societyId, month, true);
      await load();
    } catch {
      setError("Could not load sample expenses.");
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(item: PersonalExpense) {
    const ok = await ask({
      title: "Delete personal expense?",
      description: `${item.category} · ${rupees(item.amount)} on ${shortDate(item.expense_date)}`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteDoc(doc(getFirebaseFirestore(), "personal_expenses", item.id));
      setNotice("Expense deleted.");
      await load();
    } catch {
      setError("Could not delete expense.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !ready) {
    return <PageLoader title="Loading your daily expenses…" subtitle="Preparing your private monthly household tracker" />;
  }

  const prevMonth = shiftMonth(month, -1);
  const nextMonth = shiftMonth(month, 1);

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <PageHero
          eyebrow={`${societyName || "Your apartment"} · Personal`}
          title="My Daily Expenses"
          subtitle={
            <span className="inline-flex items-center gap-1.5">
              <LockKeyhole className="size-3.5 text-sky-300" aria-hidden="true" />
              Private household tracker — only visible to you.
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-full border border-white/20 bg-white/10 p-1">
                <button
                  type="button"
                  disabled={month <= MIN_ACCOUNTING_MONTH}
                  onClick={() => setMonth(clampAccountingMonth(prevMonth, maxMonth))}
                  aria-label="Previous month"
                  className="flex size-7 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-40"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <input
                  type="month"
                  min={MIN_ACCOUNTING_MONTH}
                  max={maxMonth}
                  value={month}
                  onChange={(e) => {
                    if (e.target.value) setMonth(clampAccountingMonth(e.target.value, maxMonth));
                  }}
                  aria-label="Select month"
                  className="bg-transparent px-1.5 text-xs font-bold text-white outline-none [color-scheme:dark]"
                />
                <button
                  type="button"
                  disabled={month >= maxMonth}
                  onClick={() => setMonth(clampAccountingMonth(nextMonth, maxMonth))}
                  aria-label="Next month"
                  className="flex size-7 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-40"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-full bg-white/15 px-3 text-xs font-bold text-white hover:bg-white/25"
                onClick={() =>
                  downloadReport(
                    new Blob([personalExpensesCsv(items, month)], { type: "text/csv;charset=utf-8" }),
                    `My-Daily-Expenses-${month}.csv`,
                  )
                }
              >
                <Download className="mr-1 size-3.5" />
                CSV
              </Button>
            </div>
          }
        />

        {error ? <Notice tone="error">{error}</Notice> : null}
        {notice ? <Notice tone="ok">{notice}</Notice> : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label={`Spent in ${monthName(month)}`} value={rupees(summary.monthTotal)} note={`${summary.entryCount} ${summary.entryCount === 1 ? "entry" : "entries"}`} />
          <Tile label="Spent today" value={rupees(summary.todayTotal)} note={shortDate(today)} />
          <Tile label="Daily average" value={rupees(summary.dailyAverage)} note="Per day this month" />
          <Panel className="flex flex-col justify-between p-5">
            <div>
              <p className="text-xs text-muted-foreground">Monthly budget</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                {summary.budget !== null ? rupees(summary.budget) : "Not set"}
              </p>
              {summary.budgetRemaining !== null ? (
                <p className={`mt-1 text-xs font-medium ${summary.budgetRemaining < 0 ? "text-destructive" : "text-sage-deep"}`}>
                  {summary.budgetRemaining >= 0
                    ? `${rupees(summary.budgetRemaining)} left (${summary.budgetPercent}% used)`
                    : `Over by ${rupees(Math.abs(summary.budgetRemaining))} (${summary.budgetPercent}%)`}
                </p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Set a target to track monthly spend</p>
              )}
            </div>
            <Button type="button" size="sm" variant="outline" className="mt-3 w-fit" onClick={() => setBudgetOpen(true)}>
              {summary.budget !== null ? "Change budget" : "Set budget"}
            </Button>
          </Panel>
        </div>

        {summary.budgetPercent !== null ? (
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full transition-all ${summary.budgetPercent > 100 ? "bg-destructive" : summary.budgetPercent > 80 ? "bg-amber-500" : "bg-primary"}`}
              style={{ width: `${Math.min(100, summary.budgetPercent)}%` }}
            />
          </div>
        ) : null}

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight">Quick add daily expense</h2>
            <div className="flex flex-wrap gap-2">
              {carryOver.length > 0 ? (
                <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void repeatLastMonth()}>
                  <Repeat className="size-3.5" />
                  Repeat {carryOver.length} from last month
                </Button>
              ) : null}
              {societyId === "s0" && (summary.entryCount === 0 || summary.budget === null) ? (
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void loadDemoSamples()}>
                  <Sparkles className="size-3.5" />
                  Load ₹20,000 sample month
                </Button>
              ) : null}
            </div>
          </div>

          <form onSubmit={addEntry} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Field label="Amount (₹)" type="number" min={1} step="1" required placeholder="e.g. 350" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <label className="block text-sm">
              <span className="font-medium text-foreground">Category</span>
              <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={category} onChange={(e) => setCategory(e.target.value)}>
                {PERSONAL_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <Field label="Date" type="date" min={`${MIN_ACCOUNTING_MONTH}-01`} max={today} required value={date} onChange={(e) => setDate(e.target.value)} />
            <label className="block text-sm">
              <span className="font-medium text-foreground">Paid via</span>
              <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={method} onChange={(e) => setMethod(e.target.value as PersonalExpenseMode)}>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </select>
            </label>
            <Field label="Note (optional)" maxLength={80} placeholder="e.g. Milk & fruits" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={isRecurring} onChange={(e) => setIsRecurring(e.target.checked)} />
                Repeat monthly
              </label>
              <PrimaryButton type="submit" disabled={busy} className="h-11 w-full">
                <Plus className="size-4" />
                {busy ? "Saving…" : "Add"}
              </PrimaryButton>
            </div>
          </form>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Panel>
            <h2 className="font-display text-xl font-semibold tracking-tight">
              Day-by-day log · {monthName(month)}
            </h2>
            {!summary.groups.length ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No personal expenses logged for {monthName(month)} yet.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                {summary.groups.map((g) => (
                  <section key={g.date} className="rounded-2xl border border-border overflow-hidden">
                    <div className="flex items-center justify-between bg-muted/50 px-4 py-2.5 text-sm font-semibold">
                      <span>{shortDate(g.date)}</span>
                      <span className="font-mono tabular-nums">{rupees(g.total)}</span>
                    </div>
                    <ul className="divide-y divide-border">
                      {g.items.map((it) => (
                        <li key={it.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-medium">
                              {it.category}
                              {it.is_recurring ? (
                                <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                                  Monthly
                                </span>
                              ) : null}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {it.method.toUpperCase()}
                              {it.note ? ` · ${it.note}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold tabular-nums">{rupees(it.amount)}</span>
                            <Button type="button" size="icon" variant="ghost" aria-label="Edit expense" onClick={() => setEditing(it)}>
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button type="button" size="icon" variant="ghost" aria-label="Delete expense" onClick={() => void removeEntry(it)}>
                              <Trash2 className="size-3.5 text-destructive" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </Panel>

          <Panel>
            <h2 className="font-display text-xl font-semibold tracking-tight">Category breakdown</h2>
            {!summary.categoryTotals.length ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Add expenses to see where your monthly spend goes.
              </p>
            ) : (
              (() => {
                const activeItem = summary.categoryTotals.find((c) => c.category === activeCategory) ?? null;
                return (
                  <div className="mt-4 space-y-5">
                    <div className="relative mx-auto h-60 w-full max-w-[260px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={summary.categoryTotals}
                            dataKey="amount"
                            nameKey="category"
                            cx="50%"
                            cy="50%"
                            innerRadius={56}
                            outerRadius={92}
                            paddingAngle={2}
                            stroke="none"
                            onMouseEnter={(_, idx) => {
                              const picked = summary.categoryTotals[idx];
                              if (picked) setActiveCategory(picked.category);
                            }}
                            onMouseLeave={() => setActiveCategory(null)}
                            onClick={(entry) => {
                              const cat = String((entry as { category?: string })?.category ?? "");
                              if (!cat) return;
                              setActiveCategory((prev) => (prev === cat ? null : cat));
                            }}
                          >
                            {summary.categoryTotals.map((c, idx) => {
                              const isFocused = !activeCategory || activeCategory === c.category;
                              return (
                                <Cell
                                  key={c.category}
                                  fill={categoryColor(c.category, idx)}
                                  fillOpacity={isFocused ? 1 : 0.35}
                                  className="cursor-pointer transition-opacity outline-none"
                                />
                              );
                            })}
                          </Pie>
                          <Tooltip
                            formatter={(val: unknown, _name: unknown, item: { payload?: { category?: string; pct?: number } }) => {
                              const pct = item?.payload?.pct ?? 0;
                              return [`${rupees(Number(val ?? 0))} (${pct}%)`, item?.payload?.category ?? "Spent"];
                            }}
                            contentStyle={{
                              borderRadius: "0.75rem",
                              border: "1px solid hsl(var(--border))",
                              background: "hsl(var(--popover))",
                              color: "hsl(var(--popover-foreground))",
                              fontSize: "0.75rem",
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                        <p className="max-w-[100px] truncate text-[11px] font-medium text-muted-foreground">
                          {activeItem ? activeItem.category : "Total spent"}
                        </p>
                        <p className="font-display text-lg font-bold tabular-nums">
                          {rupees(activeItem ? activeItem.amount : summary.monthTotal)}
                        </p>
                        {activeItem ? (
                          <p className="text-[11px] font-semibold text-primary">{activeItem.pct}%</p>
                        ) : null}
                      </div>
                    </div>

                    <ul className="divide-y divide-border border-t border-border pt-2">
                      {summary.categoryTotals.map((c, idx) => {
                        const color = categoryColor(c.category, idx);
                        const isSelected = activeCategory === c.category;
                        return (
                          <li key={c.category}>
                            <button
                              type="button"
                              onMouseEnter={() => setActiveCategory(c.category)}
                              onMouseLeave={() => setActiveCategory(null)}
                              onClick={() => setActiveCategory((prev) => (prev === c.category ? null : c.category))}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                                isSelected ? "bg-muted" : "hover:bg-muted/50"
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <span
                                  className="size-3 shrink-0 rounded-full"
                                  style={{ backgroundColor: color }}
                                  aria-hidden="true"
                                />
                                <span className="truncate font-medium">{c.category}</span>
                              </span>
                              <span className="shrink-0 font-mono tabular-nums">
                                {rupees(c.amount)} <span className="text-xs text-muted-foreground">({c.pct}%)</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })()
            )}
          </Panel>
        </div>
      </div>

      {budgetOpen ? (
        <Modal title={`Monthly budget · ${monthName(month)}`} onClose={() => setBudgetOpen(false)}>
          <form onSubmit={saveBudget} className="space-y-4">
            <Field
              label="Target budget (₹) — set 0 to clear"
              type="number"
              min={0}
              step="100"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setBudgetOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save budget"}</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {editing ? (
        <EditExpenseModal
          item={editing}
          maxDate={today}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice("Expense updated.");
            await load();
          }}
        />
      ) : null}

      {confirmDialog}
    </main>
  );
}

function EditExpenseModal({
  item,
  maxDate,
  onClose,
  onSaved,
}: {
  item: PersonalExpense;
  maxDate: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(item.amount));
  const [category, setCategory] = useState(item.category);
  const [date, setDate] = useState(item.expense_date);
  const [method, setMethod] = useState<PersonalExpenseMode>(item.method);
  const [note, setNote] = useState(item.note ?? "");
  const [isRecurring, setIsRecurring] = useState(item.is_recurring);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setErr("Amount must be greater than 0.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await updateDoc(doc(getFirebaseFirestore(), "personal_expenses", item.id), {
        amount: parsed,
        category,
        expense_date: date,
        expense_month: date.slice(0, 7),
        method,
        note: note.trim() || null,
        is_recurring: isRecurring,
        updated_at: new Date().toISOString(),
      });
      await onSaved();
    } catch {
      setErr("Could not update expense.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit personal expense" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Amount (₹)" type="number" min={1} step="1" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        <label className="block text-sm">
          <span className="font-medium text-foreground">Category</span>
          <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={category} onChange={(e) => setCategory(e.target.value)}>
            {PERSONAL_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date" type="date" min={`${MIN_ACCOUNTING_MONTH}-01`} max={maxDate} required value={date} onChange={(e) => setDate(e.target.value)} />
          <label className="block text-sm">
            <span className="font-medium text-foreground">Paid via</span>
            <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={method} onChange={(e) => setMethod(e.target.value as PersonalExpenseMode)}>
              <option value="upi">UPI</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
            </select>
          </label>
        </div>
        <Field label="Note (optional)" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={isRecurring} onChange={(e) => setIsRecurring(e.target.checked)} />
          Repeat monthly
        </label>
        {err ? <Notice tone="error">{err}</Notice> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
        </div>
      </form>
    </Modal>
  );
}
