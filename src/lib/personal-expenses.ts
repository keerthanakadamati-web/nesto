import { societyDate } from "@/lib/accounting-date";
import { csvCell } from "@/lib/report-downloads";

export const PERSONAL_EXPENSE_CATEGORIES = [
  "Groceries",
  "Milk & Veg",
  "Maid & Cook",
  "Utilities & Bills",
  "Internet & Mobile",
  "Flat Repairs",
  "Medical",
  "Transport",
  "Other",
] as const;

export type PersonalExpenseCategory = (typeof PERSONAL_EXPENSE_CATEGORIES)[number];

export type PersonalExpenseMode = "upi" | "cash" | "card";

export type PersonalExpense = {
  id: string;
  user_id: string;
  society_id: string;
  expense_date: string;
  expense_month: string;
  category: string;
  amount: number;
  method: PersonalExpenseMode;
  note: string | null;
  is_recurring: boolean;
  created_at: string;
};

export type DayExpenseGroup = {
  date: string;
  total: number;
  items: PersonalExpense[];
};

export type PersonalMonthSummary = {
  month: string;
  monthTotal: number;
  todayTotal: number;
  dailyAverage: number;
  entryCount: number;
  groups: DayExpenseGroup[];
  categoryTotals: { category: string; amount: number; pct: number }[];
  budget: number | null;
  budgetRemaining: number | null;
  budgetPercent: number | null;
};

export function shiftMonth(ym: string, delta: number): string {
  const [y = 2026, m = 4] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function daysElapsedInMonth(month: string, today = societyDate()): number {
  const todayMonth = today.slice(0, 7);
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (month < todayMonth) return totalDays;
  if (month > todayMonth) return 1;
  return Math.max(1, Number(today.slice(8, 10)) || 1);
}

export function summarizePersonalMonth(
  items: PersonalExpense[],
  month: string,
  budget: number | null,
  today = societyDate(),
): PersonalMonthSummary {
  const monthItems = items
    .filter((it) => (it.expense_month || it.expense_date.slice(0, 7)) === month)
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));

  let monthTotal = 0;
  let todayTotal = 0;
  const byDate = new Map<string, DayExpenseGroup>();
  const byCat = new Map<string, number>();

  for (const it of monthItems) {
    const amt = Number.isFinite(Number(it.amount)) ? Number(it.amount) : 0;
    monthTotal += amt;
    if (it.expense_date === today) todayTotal += amt;

    const existing = byDate.get(it.expense_date);
    if (existing) {
      existing.total += amt;
      existing.items.push(it);
    } else {
      byDate.set(it.expense_date, { date: it.expense_date, total: amt, items: [it] });
    }

    const cat = it.category || "Other";
    byCat.set(cat, (byCat.get(cat) ?? 0) + amt);
  }

  const groups = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  const categoryTotals = Array.from(byCat.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      pct: monthTotal > 0 ? Math.round((amount / monthTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const elapsed = daysElapsedInMonth(month, today);
  const dailyAverage = monthTotal > 0 ? Math.round(monthTotal / elapsed) : 0;

  const validBudget = typeof budget === "number" && Number.isFinite(budget) && budget > 0 ? budget : null;
  const budgetRemaining = validBudget !== null ? validBudget - monthTotal : null;
  const budgetPercent = validBudget !== null ? Math.min(999, Math.round((monthTotal / validBudget) * 100)) : null;

  return {
    month,
    monthTotal,
    todayTotal,
    dailyAverage,
    entryCount: monthItems.length,
    groups,
    categoryTotals,
    budget: validBudget,
    budgetRemaining,
    budgetPercent,
  };
}

function recurringSignature(item: Pick<PersonalExpense, "category" | "amount" | "note">): string {
  return `${item.category.toLowerCase()}|${Math.round(Number(item.amount) || 0)}|${(item.note ?? "").trim().toLowerCase()}`;
}

/** Returns recurring items from the previous month that do not already exist in targetMonth. */
export function recurringCarryOverCandidates(
  allItems: PersonalExpense[],
  targetMonth: string,
): Omit<PersonalExpense, "id" | "created_at">[] {
  const prevMonth = shiftMonth(targetMonth, -1);
  const prevRecurring = allItems.filter(
    (it) => (it.expense_month || it.expense_date.slice(0, 7)) === prevMonth && it.is_recurring,
  );
  if (!prevRecurring.length) return [];

  const existingTarget = new Set(
    allItems
      .filter((it) => (it.expense_month || it.expense_date.slice(0, 7)) === targetMonth)
      .map(recurringSignature),
  );

  const [ty = 2026, tm = 1] = targetMonth.split("-").map(Number);
  const maxDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();

  const candidates: Omit<PersonalExpense, "id" | "created_at">[] = [];
  for (const item of prevRecurring) {
    const sig = recurringSignature(item);
    if (existingTarget.has(sig)) continue;
    existingTarget.add(sig);
    const origDay = Number(item.expense_date.slice(8, 10)) || 1;
    const clampedDay = String(Math.min(origDay, maxDay)).padStart(2, "0");
    candidates.push({
      user_id: item.user_id,
      society_id: item.society_id,
      expense_date: `${targetMonth}-${clampedDay}`,
      expense_month: targetMonth,
      category: item.category,
      amount: Number(item.amount),
      method: item.method,
      note: item.note,
      is_recurring: true,
    });
  }
  return candidates;
}

export const DEMO_MONTHLY_BUDGET = 20000;

export function buildDemoPersonalExpenses(month: string, today = societyDate()): {
  key: string;
  expense_date: string;
  category: PersonalExpenseCategory;
  amount: number;
  method: PersonalExpenseMode;
  note: string;
  is_recurring: boolean;
}[] {
  const clampDay = (day: number) => {
    const [y = 2026, m = 4] = month.split("-").map(Number);
    const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const candidate = `${month}-${String(Math.min(day, maxDay)).padStart(2, "0")}`;
    return candidate > today ? today : candidate;
  };
  return [
    { key: "maid", expense_date: clampDay(1), category: "Maid & Cook", amount: 4000, method: "upi", note: "Monthly maid & cook", is_recurring: true },
    { key: "net", expense_date: clampDay(1), category: "Internet & Mobile", amount: 999, method: "card", note: "Fiber broadband & mobile", is_recurring: true },
    { key: "milk1", expense_date: clampDay(1), category: "Milk & Veg", amount: 240, method: "cash", note: "Morning milk & vegetables", is_recurring: false },
    { key: "groc", expense_date: clampDay(2), category: "Groceries", amount: 3450, method: "upi", note: "Monthly provisions & staples", is_recurring: false },
    { key: "util", expense_date: clampDay(2), category: "Utilities & Bills", amount: 1850, method: "upi", note: "Electricity & cooking gas", is_recurring: false },
    { key: "trans", expense_date: clampDay(3), category: "Transport", amount: 650, method: "upi", note: "Fuel & cab rides", is_recurring: false },
    { key: "med", expense_date: clampDay(4), category: "Medical", amount: 480, method: "card", note: "Pharmacy & essentials", is_recurring: false },
    { key: "milk2", expense_date: today.slice(0, 7) === month ? today : clampDay(5), category: "Milk & Veg", amount: 320, method: "cash", note: "Fresh fruits & dairy", is_recurring: false },
  ];
}

export function personalExpensesCsv(items: PersonalExpense[], month: string): string {
  const monthItems = items
    .filter((it) => (it.expense_month || it.expense_date.slice(0, 7)) === month)
    .sort((a, b) => a.expense_date.localeCompare(b.expense_date));
  const total = monthItems.reduce((sum, it) => sum + Number(it.amount || 0), 0);
  const rows: unknown[][] = [
    ["Personal Monthly Daily Expenses", month],
    [],
    ["Date", "Category", "Note", "Mode", "Recurring", "Amount (INR)"],
    ...monthItems.map((it) => [
      it.expense_date,
      it.category,
      it.note ?? "",
      it.method.toUpperCase(),
      it.is_recurring ? "Yes" : "No",
      it.amount,
    ]),
    [],
    ["Total Spent", "", "", "", "", total],
  ];
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
