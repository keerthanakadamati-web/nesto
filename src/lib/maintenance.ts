export type BillingFlat = { id: string; billing_start: string };
export type BillingPayment = { flat_id: string; amount: number; paid_on: string; status: string };

export function monthBounds(month: string) {
  const [year = 2026, m = 1] = month.split("-").map(Number);
  return { start: `${month}-01`, next: m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, "0")}-01` };
}

/** Mirrors the existing database's 1500/month, oldest-dues-first rule. */
export function maintenanceStatement(flat: BillingFlat, payments: BillingPayment[], month: string) {
  const { start, next } = monthBounds(month);
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const [by = 2026, bm = 1] = flat.billing_start.split("-").map(Number);
  const months = Math.max((y - by) * 12 + m - bm + 1, 0);
  const paid = payments.filter((p) => p.flat_id === flat.id && p.status === "confirmed" && p.paid_on < next).reduce((sum, p) => sum + Number(p.amount), 0);
  const billed = months > 0 ? 1500 : 0;
  const previous = Math.max(Math.max(months - 1, 0) * 1500 - paid, 0);
  const outstanding = Math.max(months * 1500 - paid, 0);
  const status = outstanding === 0 ? "paid" : outstanding % 1500 !== 0 ? "partial" : "outstanding";
  return { billed, previous, outstanding, paid, status, dueDate: start };
}