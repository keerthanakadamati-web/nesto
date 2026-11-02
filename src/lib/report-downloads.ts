export type ReportSnapshot = {
  periodStart: string; periodEnd: string; asOf: string; basis: string;
  openingOutstanding: number; maintenanceBilled: number; maintenanceCollected: number; outstandingDues: number;
  otherReceipts: number; totalIncome: number; totalExpenses: number; openingBalance: number; closingBalance: number;
  openingBalanceRecorded: boolean;
  openingAdvanceCredit?: number;
  closingAdvanceCredit?: number;
  expenseCategories: { category: string; amount: number }[];
  transactions: { id: string; date: string; kind: string; flat: string | null; amount: number; method: string; reference: string | null; description: string; accounting_month: string }[];
};
export type FinancialReport = {
  id: string; period_type: string; period_start: string; period_end: string; generated_at: string;
  prepared_email: string; prepared_by: string; status: string; submitted_at: string | null;
  secretary_reviewed_at: string | null; president_reviewed_at: string | null; approved_at: string | null;
  snapshot: ReportSnapshot;
};
export const summaryFields = [
  ["Opening outstanding dues", "openingOutstanding"], ["Maintenance billed", "maintenanceBilled"],
  ["Maintenance collected", "maintenanceCollected"], ["Outstanding dues", "outstandingDues"],
  ["Other receipts", "otherReceipts"], ["Total income", "totalIncome"], ["Total expenses", "totalExpenses"],
  ["Opening fund balance", "openingBalance"], ["Closing fund balance", "closingBalance"],
] as const;

export function reportPeriod(report: FinancialReport) {
  const end = new Date(`${report.period_end}T00:00:00Z`); end.setUTCDate(end.getUTCDate() - 1);
  return `${report.period_start} to ${end.toISOString().slice(0, 10)}`;
}
export function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function reportCsv(report: FinancialReport) {
  const s = report.snapshot;
  const rows: unknown[][] = [["NestLedger", "LABANYA ENCLAVE"], ["Report period", reportPeriod(report)], ["Report type", report.period_type], ["As of", s.asOf], ["Generated at", report.generated_at], ["Prepared by", report.prepared_email], ["Status", report.status], ["Submitted at", report.submitted_at], ["Secretary reviewed at", report.secretary_reviewed_at], ["President reviewed at", report.president_reviewed_at], ["Approved at", report.approved_at], [], ["Summary", "Amount (INR)"]];
  summaryFields.forEach(([label, key]) => rows.push([label, s[key]]));
  if (s.openingAdvanceCredit !== undefined) rows.push(["Opening advance credit", s.openingAdvanceCredit], ["Closing advance credit", s.closingAdvanceCredit ?? 0]);
  rows.push([], ["Accounting basis", s.basis], ["Opening fund balance", s.openingBalanceRecorded ? "Recorded" : "No opening balance recorded; existing zero default used"], [], ["Expense category", "Amount (INR)"]);
  s.expenseCategories.forEach((e) => rows.push([e.category, e.amount]));
  rows.push([], ["Transaction ID", "Date", "Type", "Flat", "Amount (INR)", "Method", "Reference", "Description / month covered", "Accounting month"]);
  s.transactions.forEach((t) => rows.push([t.id, t.date, t.kind, t.flat, t.amount, t.method, t.reference, t.description, t.accounting_month]));
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
export async function reportPdf(report: FinancialReport) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF(); let y = 18;
  const line = (text: string, size = 10) => {
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, 178) as string[];
    for (const part of lines) {
      if (y > 276) { pdf.addPage(); y = 18; }
      pdf.text(part, 16, y); y += size === 16 ? 9 : 5;
    }
  };
  line("NestLedger | LABANYA ENCLAVE", 16);
  line(`${report.period_type === "yearly" ? "Financial year / year-to-date" : "Monthly"} financial report`, 12);
  line(`Period: ${reportPeriod(report)} | As of: ${report.snapshot.asOf}`);
  line(`Generated: ${report.generated_at} | Prepared by: ${report.prepared_email}`);
  line(`Status: ${report.status} | Submitted: ${report.submitted_at ?? "Not submitted"}`);
  line(`Secretary reviewed: ${report.secretary_reviewed_at ?? "Not reviewed"}`);
  line(`President reviewed: ${report.president_reviewed_at ?? "Not reviewed"}`);
  line(`Approved: ${report.approved_at ?? "Not approved"}`); y += 4;
  summaryFields.forEach(([label, key]) => line(`${label}: INR ${Number(report.snapshot[key]).toFixed(2)}`));
  if (report.snapshot.openingAdvanceCredit !== undefined) { line(`Opening advance credit: INR ${Number(report.snapshot.openingAdvanceCredit).toFixed(2)}`); line(`Closing advance credit: INR ${Number(report.snapshot.closingAdvanceCredit ?? 0).toFixed(2)}`); }
  y += 4; line("Accounting basis", 12); line(report.snapshot.basis);
  if (!report.snapshot.openingBalanceRecorded) line("No FY opening fund balance is recorded; the existing zero default is used.");
  y += 4; line("Expenses by category", 12);
  if (!report.snapshot.expenseCategories.length) line("No expense records in this period.");
  report.snapshot.expenseCategories.forEach((e) => line(`${e.category}: INR ${Number(e.amount).toFixed(2)}`));
  y += 4; line("Transaction details", 12);
  if (!report.snapshot.transactions.length) line("No confirmed payment or expense records in this period.");
  report.snapshot.transactions.forEach((t) => {
    line(`${t.date} | ${t.kind} | ${t.flat ? `Flat ${t.flat} | ` : ""}INR ${Number(t.amount).toFixed(2)} | ${t.method}`);
    line(`ID: ${t.id} | Reference: ${t.reference ?? "-"}`);
    line(`${t.description} | Accounting month: ${t.accounting_month}`); y += 3;
  });
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { pdf.setPage(i); pdf.setFontSize(9); pdf.text(`Report ${report.id} | Page ${i} of ${pages}`, 16, 290); }
  return pdf.output("blob");
}
export function downloadReport(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    void navigator.share({ files: [file], title: filename }).catch(() => {}); return;
  }
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}