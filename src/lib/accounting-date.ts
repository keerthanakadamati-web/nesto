/** Platform launch accounting floor: SadanCloud is effective from FY 2026-27 (April 2026) onward. */
export const MIN_ACCOUNTING_FY = 2026;
export const MIN_ACCOUNTING_MONTH = "2026-04";

/** Society calendar date, independent of the browser/server's local timezone. */
export function societyDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
/** Converts an ISO timestamp or YYYY-MM-DD string to the society's YYYY-MM-DD calendar date. */
export function societyDateFromTimestamp(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return societyDate(parsed);
}
/** Hides announcements posted before a non-committee user's account login date. */
export function isAnnouncementVisibleSince(
  announcement: { created_at?: unknown; event_date?: unknown },
  sinceDate: string | null | undefined,
): boolean {
  const cutoff = typeof sinceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sinceDate) ? sinceDate : null;
  if (!cutoff) return true;
  const postedDate =
    societyDateFromTimestamp(typeof announcement.created_at === "string" ? announcement.created_at : null) ??
    societyDateFromTimestamp(typeof announcement.event_date === "string" ? announcement.event_date : null);
  if (!postedDate) return false;
  return postedDate >= cutoff;
}
/** Identifies past announcements (expired or before today) eligible for committee cleanup. */
export function isOldAnnouncement(
  announcement: { event_date?: string | null; expires_on?: string | null },
  today = societyDate(),
): boolean {
  if (announcement.expires_on && /^\d{4}-\d{2}-\d{2}$/.test(announcement.expires_on)) {
    return announcement.expires_on < today;
  }
  return Boolean(announcement.event_date && /^\d{4}-\d{2}-\d{2}$/.test(announcement.event_date) && announcement.event_date < today);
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