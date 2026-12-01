/** Platform launch accounting floor: SadanCloud is effective from FY 2026-27 (April 2026) onward. */
export const MIN_ACCOUNTING_FY = 2026;
export const MIN_ACCOUNTING_MONTH = "2026-04";

/** Society calendar date, independent of the browser/server's local timezone. */
export function societyDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function clampAccountingMonth(month: string, maxMonth = societyDate().slice(0, 7)): string {
  const upper = maxMonth < MIN_ACCOUNTING_MONTH ? MIN_ACCOUNTING_MONTH : maxMonth;
  if (!month || month < MIN_ACCOUNTING_MONTH) return MIN_ACCOUNTING_MONTH;
  if (month > upper) return upper;
  return month;
}
export function clampAccountingFy(fy: number, maxFy: number): number {
  const upper = Math.max(MIN_ACCOUNTING_FY, maxFy);
  return Math.max(MIN_ACCOUNTING_FY, Math.min(upper, fy));
}
export function periodCutoff(month: string, today = societyDate()) {
  const [year = 2026, m = 1] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return end < today ? end : today;
}
export function expenseAccountingMonth(expense: { expense_month?: string | null; expense_date: string }) {
  return expense.expense_month || expense.expense_date.slice(0, 7);
}