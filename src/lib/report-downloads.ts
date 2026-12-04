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
  secretary_reviewed_by?: string | null; president_reviewed_by?: string | null;
  approved_by?: string | null; approved_email?: string | null;
  snapshot: ReportSnapshot;
};
export const summaryFields = [
  ["Opening outstanding dues", "openingOutstanding"], ["Maintenance billed", "maintenanceBilled"],
  ["Maintenance collected", "maintenanceCollected"], ["Outstanding dues", "outstandingDues"],
  ["Other receipts", "otherReceipts"], ["Total income", "totalIncome"], ["Total expenses", "totalExpenses"],
  ["Opening fund balance", "openingBalance"], ["Closing fund balance", "closingBalance"],
] as const;

export type AuditLedger = {
  cashMaintenance: number;
  bankMaintenance: number;
  receiptsTotal: number;
  paymentsTotal: number;
  surplus: number;
  ieTotal: number;
  bsTotal: number;
};

export function buildAuditLedger(s: ReportSnapshot): AuditLedger {
  const transactions = Array.isArray(s.transactions) ? s.transactions : [];
  const totalExpenses = Number(s.totalExpenses ?? (s as unknown as Record<string, unknown>)["expensesTotal"] ?? 0);
  const cashMaintenance = transactions
    .filter((t) => (t.kind === "Maintenance" || String(t.kind ?? "").toLowerCase() === "receipt") && (t.method || "").toLowerCase() === "cash")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const bankMaintenance = Math.max(0, Number(s.maintenanceCollected || 0) - cashMaintenance);
  const receiptsTotal = Number(s.openingBalance || 0) + Number(s.maintenanceCollected || 0) + Number(s.otherReceipts || 0);
  const paymentsTotal = totalExpenses + Number(s.closingBalance || 0);
  const totalIncome = Number(s.totalIncome ?? (Number(s.maintenanceCollected || 0) + Number(s.otherReceipts || 0)));
  const surplus = totalIncome - totalExpenses;
  const ieTotal = Math.max(totalIncome, totalExpenses);
  const bsTotal = Number(s.closingBalance || 0);
  return { cashMaintenance, bankMaintenance, receiptsTotal, paymentsTotal, surplus, ieTotal, bsTotal };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function reportFormat(report: FinancialReport) {
  return report.period_type === "yearly" ? "annual-audit" : "period-summary";
}

export type SummaryRow = { label: string; amount?: number; detail?: string; emphasis?: boolean };

export type PeriodLedgerRow = {
  id: string;
  date: string;
  particulars: string;
  flat: string | null;
  mode: string;
  reference: string | null;
  cashIn: number | null;
  expense: number | null;
  balance: number;
};

export function buildPeriodLedger(s: ReportSnapshot): {
  rows: PeriodLedgerRow[];
  openingBalance: number;
  totalCashIn: number;
  totalExpenses: number;
  closingBalance: number;
} {
  const rawTransactions = Array.isArray(s.transactions) ? s.transactions : [];
  const otherReceipts = Number(s.otherReceipts ?? 0);
  const hasExplicitOther = rawTransactions.some((t) => String(t.kind ?? "").toLowerCase() === "other");
  const maintenanceCollected = Number(s.maintenanceCollected ?? 0);
  const receiptTxTotal = rawTransactions
    .filter((t) => String(t.kind ?? "").toLowerCase() !== "expense")
    .reduce((sum, t) => sum + Number(t.amount ?? 0), 0);
  const transactions =
    otherReceipts > 0 && !hasExplicitOther && Math.abs(receiptTxTotal - maintenanceCollected) < 1
      ? [
          ...rawTransactions,
          {
            id: "other-receipts",
            date: isoDateStr(s.asOf || s.periodStart),
            kind: "Other",
            flat: null,
            amount: otherReceipts,
            method: "bank",
            reference: null,
            description: "Other Receipts",
            accounting_month: isoDateStr(s.periodStart).slice(0, 7),
          },
        ]
      : rawTransactions;
  const sorted = [...transactions].sort((a, b) => {
    const byDate = isoDateStr(a.date).localeCompare(isoDateStr(b.date));
    if (byDate !== 0) return byDate;
    return String(a.kind ?? "").localeCompare(String(b.kind ?? ""));
  });
  let running = Number(s.openingBalance ?? 0);
  let totalCashIn = 0;
  let totalExpenses = 0;
  const rows: PeriodLedgerRow[] = sorted.map((t, idx) => {
    const amount = Number(t.amount ?? 0);
    const isExpense = String(t.kind ?? "").toLowerCase() === "expense";
    if (isExpense) {
      running -= amount;
      totalExpenses += amount;
    } else {
      running += amount;
      totalCashIn += amount;
    }
    return {
      id: t.id || `tx-${idx}`,
      date: isoDateStr(t.date),
      particulars: String(t.description || "").trim() || (isExpense ? "Expense" : "Maintenance"),
      flat: t.flat ?? null,
      mode: (t.method || "").toUpperCase(),
      reference: t.reference ?? null,
      cashIn: isExpense ? null : amount,
      expense: isExpense ? amount : null,
      balance: running,
    };
  });
  return {
    rows,
    openingBalance: Number(s.openingBalance ?? 0),
    totalCashIn,
    totalExpenses,
    closingBalance: Number(s.closingBalance ?? running),
  };
}

// Presentation only: totals always come from the immutable report snapshot.
export function buildSummaryStatement(s: ReportSnapshot): SummaryRow[] {
  const transactions = Array.isArray(s.transactions) ? s.transactions : [];
  const expenseCategories = Array.isArray(s.expenseCategories) ? s.expenseCategories : [];
  const openingBalance = Number(s.openingBalance ?? 0);
  const maintenanceCollected = Number(s.maintenanceCollected ?? 0);
  const otherReceipts = Number(s.otherReceipts ?? 0);
  const totalExpenses = Number(s.totalExpenses ?? (s as unknown as Record<string, unknown>)["expensesTotal"] ?? 0);
  const closingBalance = Number(s.closingBalance ?? 0);
  const expenses = transactions
    .filter((t) => String(t.kind ?? "").toLowerCase() === "expense")
    .sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
  return [
    { label: "Opening balance (Cash & Bank / Corpus Fund)", amount: openingBalance, emphasis: true },
    { label: "Receipts", emphasis: true },
    { label: "Maintenance collection — all flats", amount: maintenanceCollected },
    ...(otherReceipts > 0 ? [{ label: "Other receipts", amount: otherReceipts }] : []),
    { label: "Total receipts", amount: maintenanceCollected + otherReceipts, emphasis: true },
    { label: "Total available (Opening + Receipts)", amount: openingBalance + maintenanceCollected + otherReceipts, emphasis: true },
    { label: "Expenses / payments", emphasis: true },
    ...(expenses.length ? expenses.map((t) => ({
      label: t.description || "Expense",
      detail: `${dmy(String(t.date ?? ""))}${t.reference ? ` · ${t.reference}` : ""}`,
      amount: Number(t.amount ?? 0),
    })) : expenseCategories.length ? expenseCategories.map((e) => ({ label: e.category, amount: Number(e.amount ?? 0) })) : [{ label: "No expenses recorded", amount: 0 }]),
    { label: "Total expenses", amount: totalExpenses, emphasis: true },
    { label: "Closing balance (Cash & Bank / Corpus Fund)", amount: closingBalance, emphasis: true },
  ];
}

export function reportDuesRows(s: ReportSnapshot): SummaryRow[] {
  const raw = s as unknown as Record<string, unknown>;
  return [
    { label: "Opening outstanding dues", amount: Number(s.openingOutstanding ?? 0) },
    { label: "Maintenance billed", amount: Number(s.maintenanceBilled ?? raw["totalBilled"] ?? 0) },
    { label: "Maintenance collected", amount: Number(s.maintenanceCollected ?? 0) },
    { label: "Closing outstanding dues", amount: Number(s.outstandingDues ?? raw["totalOutstanding"] ?? 0) },
    ...(s.closingAdvanceCredit !== undefined ? [
      { label: "Opening advance credit", amount: Number(s.openingAdvanceCredit ?? 0) },
      { label: "Closing advance credit", amount: Number(s.closingAdvanceCredit ?? 0) },
    ] : []),
  ];
}

function isoDateStr(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (value && typeof value === "object") {
    const obj = value as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === "function") {
      const d = obj.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString();
    }
    if (typeof obj.seconds === "number") {
      return new Date(obj.seconds * 1000).toISOString();
    }
  }
  return "";
}

export function reportPeriodLabel(report: FinancialReport, fyStartMonth = 4) {
  const startStr = isoDateStr(report.period_start);
  const [y = 0, m = 1] = startStr.split("-").map(Number);
  if (report.period_type === "yearly") {
    return fyStartMonth === 1 ? `FY ${y}` : `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;
  }
  if (report.period_type === "quarterly") {
    const offset = (((m - fyStartMonth) % 12) + 12) % 12;
    const q = Math.floor(offset / 3) + 1;
    const endM = ((m + 1) % 12) + 1;
    return `Q${q} (${SHORT_MONTHS[m - 1] ?? ""}–${SHORT_MONTHS[endM - 1] ?? ""} ${y})`;
  }
  return `${MONTHS[m - 1] ?? ""} ${y}`.trim();
}

export function reportPeriod(report: FinancialReport) {
  const start = isoDateStr(report.period_start).slice(0, 10);
  const endRaw = isoDateStr(report.period_end).slice(0, 10);
  if (!endRaw) return start;
  const end = new Date(`${endRaw}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return `${start} to ${endRaw}`;
  end.setUTCDate(end.getUTCDate() - 1);
  return `${start} to ${end.toISOString().slice(0, 10)}`;
}

function dmy(iso: unknown) {
  const str = isoDateStr(iso);
  const [y, m, d] = str.slice(0, 10).split("-");
  return d && m && y ? `${d}-${m}-${y}` : str;
}

function periodEndIso(report: FinancialReport) {
  const endRaw = isoDateStr(report.period_end).slice(0, 10);
  if (!endRaw) return isoDateStr(report.period_start).slice(0, 10);
  const end = new Date(`${endRaw}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return endRaw;
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

export function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function reportCsv(report: FinancialReport, societyName?: string | null, fyStartMonth = 4) {
  const s = report.snapshot;
  const L = buildAuditLedger(s);
  const soc = (societyName?.trim() || "Apartment Society").toUpperCase();
  if (reportFormat(report) === "period-summary") {
    const ledger = buildPeriodLedger(s);
    const rows: unknown[][] = [
      [soc],
      ["Financial Summary", reportPeriodLabel(report, fyStartMonth), `${dmy(report.period_start)} to ${dmy(periodEndIso(report))}`],
      ["As of", s.asOf, "Prepared by", report.prepared_email, "Status", report.status],
      [], ["Particulars", "Date / Reference", "Amount (INR)"],
      ...buildSummaryStatement(s).map((r) => [r.label, r.detail ?? "", r.amount ?? ""]),
      [], ["MAINTENANCE DUES", "", "Amount (INR)"],
      ...reportDuesRows(s).map((r) => [r.label, "", r.amount]),
      [], ["TRANSACTION LEDGER (CASH IN & EXPENSES)"],
      ["Date", "Particulars", "Flat", "Mode", "Reference", "Cash In (INR)", "Expenses (INR)", "Balance (INR)"],
      [dmy(report.period_start), "Opening Balance", "", "", "", "", "", ledger.openingBalance],
      ...ledger.rows.map((r) => [
        dmy(r.date),
        r.particulars,
        r.flat ?? "",
        r.mode,
        r.reference ?? "",
        r.cashIn ?? "",
        r.expense ?? "",
        r.balance,
      ]),
      ["", "Totals / Closing Balance", "", "", "", ledger.totalCashIn, ledger.totalExpenses, ledger.closingBalance],
      [], ["Accounting basis", s.basis],
      ["President signature", "Secretary signature", "Treasurer signature"],
    ];
    return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  }
  const expenseCategories = Array.isArray(s.expenseCategories) ? s.expenseCategories : [];
  const transactions = Array.isArray(s.transactions) ? s.transactions : [];
  const rows: unknown[][] = [
    [soc],
    ["Audited Ledger Report", reportPeriodLabel(report, fyStartMonth), `${dmy(report.period_start)} to ${dmy(periodEndIso(report))}`],
    ["As of", s.asOf, "Prepared by", report.prepared_email, "Status", report.status],
    [],
    ["RECEIPTS & PAYMENTS ACCOUNT"],
    ["Receipts", "Amount (INR)", "Payments", "Amount (INR)"],
    ["Opening Balance (Cash & Bank)", s.openingBalance, ...(expenseCategories[0] ? [`By ${expenseCategories[0].category}`, expenseCategories[0].amount] : ["Closing Balance (Cash & Bank)", s.closingBalance])],
  ];
  const leftR: [string, number][] = [
    ["To Monthly Maintenance - Cash", L.cashMaintenance],
    ["To Monthly Maintenance - Bank / UPI", L.bankMaintenance],
    ...(Number(s.otherReceipts ?? 0) > 0 ? [["To Other Receipts", s.otherReceipts] as [string, number]] : []),
  ];
  const rightP: [string, number][] = [
    ...expenseCategories.slice(1).map((e) => [`By ${e.category}`, e.amount] as [string, number]),
    ...(expenseCategories.length > 0 ? [["Closing Balance (Cash & Bank)", s.closingBalance] as [string, number]] : []),
  ];
  for (let i = 0; i < Math.max(leftR.length, rightP.length); i++) {
    rows.push([leftR[i]?.[0] ?? "", leftR[i]?.[1] ?? "", rightP[i]?.[0] ?? "", rightP[i]?.[1] ?? ""]);
  }
  rows.push(["Total Receipts", L.receiptsTotal, "Total Payments", L.paymentsTotal], []);
  rows.push(["INCOME & EXPENDITURE ACCOUNT"], ["Expenditure", "Amount (INR)", "Income", "Amount (INR)"]);
  const expRows: [string, number][] = [
    ...expenseCategories.map((e) => [`To ${e.category}`, e.amount] as [string, number]),
    ...(L.surplus >= 0 ? [["To Excess of Income Over Expenditure", L.surplus] as [string, number]] : []),
  ];
  const incRows: [string, number][] = [
    ["By Monthly Maintenance", s.maintenanceCollected],
    ...(Number(s.otherReceipts ?? 0) > 0 ? [["By Other Receipts", s.otherReceipts] as [string, number]] : []),
    ...(L.surplus < 0 ? [["By Excess of Expenditure Over Income", Math.abs(L.surplus)] as [string, number]] : []),
  ];
  for (let i = 0; i < Math.max(expRows.length, incRows.length); i++) {
    rows.push([expRows[i]?.[0] ?? "", expRows[i]?.[1] ?? "", incRows[i]?.[0] ?? "", incRows[i]?.[1] ?? ""]);
  }
  rows.push(["Total Expenditure", L.ieTotal, "Total Income", L.ieTotal], []);
  rows.push(
    ["BALANCE SHEET", `As on ${dmy(periodEndIso(report))}`],
    ["Liabilities", "Amount (INR)", "Assets", "Amount (INR)"],
    ["Corpus Fund (Opening Balance)", s.openingBalance, "Cash & Bank Balance (Closing Fund)", s.closingBalance],
    [L.surplus >= 0 ? "Add: Excess of Income Over Expenditure" : "Less: Excess of Expenditure Over Income", Math.abs(L.surplus), "", ""],
    ["Total Liabilities", L.bsTotal, "Total Assets", L.bsTotal],
    [],
    ["RECONCILIATION & DUES SUMMARY", "Amount (INR)"],
  );
  summaryFields.forEach(([label, key]) => rows.push([label, s[key]]));
  if (s.openingAdvanceCredit !== undefined) rows.push(["Opening advance credit", s.openingAdvanceCredit], ["Closing advance credit", s.closingAdvanceCredit ?? 0]);
  rows.push([], ["Accounting basis", s.basis], [], ["TRANSACTION LEDGER"], ["Transaction ID", "Date", "Type", "Flat", "Amount (INR)", "Method", "Reference", "Particulars", "Accounting month"]);
  transactions.forEach((t) => rows.push([t.id, t.date, t.kind, t.flat, t.amount, t.method, t.reference, t.description, t.accounting_month]));
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function reportFileName(report: FinancialReport, ext: "pdf" | "csv", societyName?: string | null, fyStartMonth = 4) {
  const [y = 0, m = 1] = isoDateStr(report.period_start).split("-").map(Number);
  const label =
    report.period_type === "yearly"
      ? fyStartMonth === 1
        ? `FY${y}`
        : `FY${y}-${String((y + 1) % 100).padStart(2, "0")}`
      : report.period_type === "quarterly"
        ? `Q${Math.floor((((m - fyStartMonth) % 12) + 12) % 12 / 3) + 1}-${y}`
        : `${MONTHS[m - 1]}-${y}`;
  const prefix = (societyName?.trim() || "Society").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "Society";
  return `${prefix}-${reportFormat(report) === "annual-audit" ? "Audit-Ledger" : "Financial-Summary"}-${label}.${ext}`;
}

const amt = (n: number) => Math.round(Number(n) || 0).toLocaleString("en-IN");
type TRow = { label: string; inner?: string; outer?: string; bold?: boolean; indent?: boolean; underlineInner?: boolean };

import { loadPdfLogoDataUrl } from "./pdf-logo";

export async function reportPdf(report: FinancialReport, societyName?: string | null, place?: string | null, fyStartMonth = 4) {
  const [{ jsPDF }, logoDataUrl] = await Promise.all([import("jspdf"), loadPdfLogoDataUrl()]);
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const s = report.snapshot;
  const L = buildAuditLedger(s);
  const W = 210, M = 14, CW = W - 2 * M;
  const soc = (societyName?.trim() || "APARTMENT OWNERS ASSOCIATION").toUpperCase();
  const fromStr = dmy(report.period_start);
  const toStr = dmy(periodEndIso(report));
  const placeText = place?.trim() ? `Place: ${place.trim()}` : "Place: ________________";
  const stampFooters = () => {
    const pages = pdf.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      pdf.setPage(i);
      pdf.setFont("times", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(60, 60, 60);
      pdf.text(`Generated via SadanCloud | ${dmy(report.generated_at)}`, M, 290);
      pdf.text(`Page ${i} of ${pages}`, W - M, 290, { align: "right" });
    }
  };

  if (reportFormat(report) === "period-summary") {
    if (logoDataUrl) pdf.addImage(logoDataUrl, "PNG", M, 10, 18, 13.7);
    pdf.setFont("times", "bold");
    pdf.setFontSize(13);
    const heading = pdf.splitTextToSize(soc, CW - 44) as string[];
    pdf.text(heading, W / 2, 16, { align: "center" });
    let y = 16 + heading.length * 5;
    pdf.setFontSize(11);
    pdf.text(`${report.period_type === "quarterly" ? "Quarterly" : "Monthly"} Financial Summary`, W / 2, y, { align: "center" });
    y += 5;
    pdf.setFont("times", "normal");
    pdf.setFontSize(9);
    pdf.text(`${fromStr} to ${toStr}`, W / 2, y, { align: "center" });
    y += 6;
    const metadata = pdf.splitTextToSize(`Prepared by: ${report.prepared_email} | ${report.status.toUpperCase()} | As of: ${dmy(s.asOf)}`, CW) as string[];
    pdf.text(metadata, M, y);
    y += metadata.length * 4 + 4;

    const statement = buildSummaryStatement(s);
    const dues = reportDuesRows(s);
    const rows: SummaryRow[] = [...statement, { label: "Maintenance dues (separate from fund balance)", emphasis: true }, ...dues];
    const tableTop = y;
    const singlePageAvailable = 239 - tableTop;
    const layout = (font: number) => {
      pdf.setFontSize(font);
      const lineH = font * 0.3528 * 1.25;
      const measured = rows.map((r) => {
        pdf.setFont("times", r.emphasis ? "bold" : "normal");
        const lines = pdf.splitTextToSize(r.detail ? `${r.label}\n${r.detail}` : r.label, CW - 40) as string[];
        return { r, lines, h: Math.max(5.5, lines.length * lineH + 2.4) };
      });
      return { measured, lineH, height: measured.reduce((sum, r) => sum + r.h, 7), font };
    };
    let fitted = layout(10);
    for (let font = 9.5; fitted.height > singlePageAvailable && font >= 8.5; font -= 0.5) fitted = layout(font);
    if (fitted.height > singlePageAvailable) fitted = layout(9.5);

    const drawSummaryHead = () => {
      pdf.setLineWidth(0.2);
      pdf.rect(M, y, CW, 7);
      pdf.setFont("times", "bold");
      pdf.setFontSize(10);
      pdf.text("Particulars", M + 2, y + 4.8);
      pdf.text("Amount (Rs.)", W - M - 2, y + 4.8, { align: "right" });
      y += 7;
    };
    drawSummaryHead();
    fitted.measured.forEach(({ r, lines, h }) => {
      if (y + h > 274) {
        pdf.addPage();
        y = 18;
        drawSummaryHead();
      }
      pdf.rect(M, y, CW, h);
      pdf.line(W - M - 36, y, W - M - 36, y + h);
      pdf.setFont("times", r.emphasis ? "bold" : "normal");
      pdf.setFontSize(fitted.font);
      pdf.text(lines, M + 2, y + fitted.lineH + 0.8);
      if (r.amount !== undefined) pdf.text(amt(r.amount), W - M - 2, y + fitted.lineH + 0.8, { align: "right" });
      y += h;
    });
    pdf.setFont("times", "normal");
    pdf.setFontSize(8);
    const basis = pdf.splitTextToSize(s.basis || "Cash receipts and approved expenses; maintenance dues tracked separately per flat.", CW) as string[];
    const basisHeight = basis.length * 3.5;
    if (y + 5 + basisHeight > 274) {
      pdf.addPage();
      y = 18;
    }
    pdf.text(basis, M, y + 5);
    y += 8 + basisHeight;
    let signatureY = Math.max(258, y);
    if (signatureY + 20 > 282) {
      pdf.addPage();
      signatureY = 24;
    }
    pdf.setFontSize(8);
    pdf.text(placeText, M, signatureY);
    pdf.text("Date: ________________", W - M, signatureY, { align: "right" });
    pdf.setFont("times", "bold");
    ["President", "Secretary", "Treasurer"].forEach((role, i) => {
      const x = M + i * CW / 3 + CW / 6;
      pdf.line(x - 22, signatureY + 13, x + 22, signatureY + 13);
      pdf.text(role, x, signatureY + 17, { align: "center" });
    });

    const ledger = buildPeriodLedger(s);
    if (ledger.rows.length > 0) {
      pdf.addPage();
      let ly = 16;
      pdf.setFont("times", "bold");
      pdf.setFontSize(12);
      const ledgerSocLines = pdf.splitTextToSize(soc, CW - 20) as string[];
      pdf.text(ledgerSocLines, W / 2, ly, { align: "center" });
      ly += ledgerSocLines.length * 5;
      pdf.setFontSize(10);
      pdf.text(`${report.period_type === "quarterly" ? "Quarterly" : "Monthly"} Ledger (Cash In & Expenses) — ${reportPeriodLabel(report, fyStartMonth)}`, W / 2, ly, { align: "center" });
      ly += 7;
      const cols = {
        date: M,
        part: M + 21,
        mode: M + 87,
        inX: M + 134,
        expX: M + 158,
        balX: W - M - 2,
      };
      const drawLedgerHead = () => {
        pdf.setLineWidth(0.2);
        pdf.rect(M, ly, CW, 7);
        pdf.setFont("times", "bold");
        pdf.setFontSize(8.5);
        pdf.text("Date", cols.date + 1.5, ly + 4.8);
        pdf.text("Particulars", cols.part + 1.5, ly + 4.8);
        pdf.text("Mode / Ref", cols.mode + 1.5, ly + 4.8);
        pdf.text("Cash In", cols.inX, ly + 4.8, { align: "right" });
        pdf.text("Expenses", cols.expX, ly + 4.8, { align: "right" });
        pdf.text("Balance", cols.balX, ly + 4.8, { align: "right" });
        ly += 7;
      };
      drawLedgerHead();
      // Opening balance row
      pdf.rect(M, ly, CW, 6);
      pdf.setFont("times", "bold");
      pdf.setFontSize(8);
      pdf.text(fromStr, cols.date + 1.5, ly + 4.2);
      pdf.text("Opening Balance (Corpus Fund)", cols.part + 1.5, ly + 4.2);
      pdf.text(amt(ledger.openingBalance), cols.balX, ly + 4.2, { align: "right" });
      ly += 6;

      pdf.setFont("times", "normal");
      for (const r of ledger.rows) {
        const label = r.flat ? `${r.particulars} (Flat ${r.flat})` : r.particulars;
        const modeRef = [r.mode, r.reference].filter(Boolean).join(" · ");
        pdf.setFontSize(8);
        const lines = pdf.splitTextToSize(label, 63) as string[];
        const modeLines = pdf.splitTextToSize(modeRef || "—", 28) as string[];
        const h = Math.max(5.5, Math.max(lines.length, modeLines.length) * 3.6 + 2);
        if (ly + h > 274) {
          pdf.addPage();
          ly = 16;
          drawLedgerHead();
          pdf.setFont("times", "normal");
          pdf.setFontSize(8);
        }
        pdf.rect(M, ly, CW, h);
        pdf.text(dmy(r.date) || "-", cols.date + 1.5, ly + 4);
        pdf.text(lines, cols.part + 1.5, ly + 4);
        pdf.text(modeLines, cols.mode + 1.5, ly + 4);
        if (r.cashIn !== null) pdf.text(amt(r.cashIn), cols.inX, ly + 4, { align: "right" });
        if (r.expense !== null) pdf.text(amt(r.expense), cols.expX, ly + 4, { align: "right" });
        pdf.text(amt(r.balance), cols.balX, ly + 4, { align: "right" });
        ly += h;
      }
      if (ly + 6.5 > 274) {
        pdf.addPage();
        ly = 16;
        drawLedgerHead();
      }
      pdf.rect(M, ly, CW, 6.5);
      pdf.setFont("times", "bold");
      pdf.setFontSize(8.5);
      pdf.text("Totals / Closing Balance", cols.part + 1.5, ly + 4.5);
      pdf.text(amt(ledger.totalCashIn), cols.inX, ly + 4.5, { align: "right" });
      pdf.text(amt(ledger.totalExpenses), cols.expX, ly + 4.5, { align: "right" });
      pdf.text(amt(ledger.closingBalance), cols.balX, ly + 4.5, { align: "right" });
    }
    stampFooters();
    return pdf.output("blob");
  }

  const drawHeader = (subtitle: string) => {
    if (logoDataUrl) pdf.addImage(logoDataUrl, "PNG", M, 7, 17, 12.9);
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("times", "bold");
    pdf.setFontSize(12.5);
    const socLines = pdf.splitTextToSize(soc, CW - 40) as string[];
    pdf.text(socLines, W / 2, 13, { align: "center" });
    const subY = 13 + socLines.length * 4.8 + 1;
    pdf.setFontSize(10.5);
    pdf.text(subtitle, W / 2, subY, { align: "center" });
    return subY + 4;
  };

  const drawSignatures = (startY: number, contSubtitle: string) => {
    let y = Math.max(startY + 8, 224);
    if (y > 238) {
      pdf.addPage();
      const top = drawHeader(contSubtitle);
      y = Math.max(top + 8, 34);
    }
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("times", "bold");
    pdf.setFontSize(9.5);
    pdf.text(placeText, M, y);
    pdf.text(`For ${soc}`, W - M, y, { align: "right" });
    pdf.setFont("times", "normal");
    pdf.text("Date: ________________", M, y + 5.5);

    const sigY = y + 24;
    pdf.setFont("times", "bold");
    pdf.setFontSize(9.5);
    pdf.text("President", W - M - 72, sigY);
    pdf.text("Secretary", W - M - 40, sigY);
    pdf.text("Treasurer", W - M, sigY, { align: "right" });

    pdf.text("Chartered Accountants / Auditor", M, sigY + 6);
    pdf.setFont("times", "normal");
    pdf.setFontSize(8.5);
    pdf.text("Signature & Seal: _______________________", M, sigY + 14);
    pdf.text("Firm Reg. No. / M. No. / UDIN: ____________", M, sigY + 20);
  };

  const drawTAccount = (
    subtitle: string,
    leftTitle: string,
    rightTitle: string,
    leftRows: TRow[],
    rightRows: TRow[],
    leftTotal: number,
    rightTotal: number,
  ) => {
    const headerEnd = drawHeader(subtitle);
    const cols = [51, 20, 20, 51, 20, 20];
    const xs: number[] = [];
    cols.reduce((acc, w) => { xs.push(acc); return acc + w; }, M);
    const topY = Math.max(26, headerEnd);
    const headH = 7.5;
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.35);
    pdf.rect(M, topY, CW, headH);
    pdf.setFont("times", "bold");
    pdf.setFontSize(9.5);
    [leftTitle, "Amount", "Amount", rightTitle, "Amount", "Amount"].forEach((h, i) => {
      pdf.text(h, (xs[i] ?? M) + (cols[i] ?? 20) / 2, topY + 5, { align: "center" });
    });

    const count = Math.max(leftRows.length, rightRows.length, 1);
    const lineH = count > 24 ? 4.2 : 4.8;
    const padY = count > 24 ? 1.6 : 2.0;
    const bodyTop = topY + headH;
    let y = bodyTop;
    for (let i = 0; i < count; i++) {
      const lr = leftRows[i];
      const rr = rightRows[i];
      const wrap = (r: TRow | undefined, c0: number) => {
        if (!r || !r.label) return [] as string[];
        pdf.setFont("times", r.bold ? "bold" : "normal");
        pdf.setFontSize(9);
        const maxW = (cols[c0] ?? 50) - (r.indent ? 6 : 3);
        return pdf.splitTextToSize(r.label, maxW) as string[];
      };
      const lLines = wrap(lr, 0);
      const rLines = wrap(rr, 3);
      const linesCount = Math.max(lLines.length, rLines.length, 1);
      const rowH = linesCount * lineH + padY;
      const drawSide = (r: TRow | undefined, lines: string[], c0: number, c1: number, c2: number) => {
        if (!r) return;
        pdf.setFont("times", r.bold ? "bold" : "normal");
        pdf.setFontSize(9);
        if (lines.length) {
          lines.forEach((ln, idx) => pdf.text(ln, (xs[c0] ?? M) + (r.indent ? 4.5 : 2), y + lineH * (idx + 1)));
        }
        const numY = y + lineH * Math.max(lines.length, 1);
        if (r.inner) {
          pdf.text(r.inner, (xs[c1] ?? M) + (cols[c1] ?? 20) - 2, numY, { align: "right" });
          if (r.underlineInner) pdf.line((xs[c1] ?? M) + 1.5, numY + 1.2, (xs[c1] ?? M) + (cols[c1] ?? 20) - 1.5, numY + 1.2);
        }
        if (r.outer) pdf.text(r.outer, (xs[c2] ?? M) + (cols[c2] ?? 20) - 2, numY, { align: "right" });
      };
      drawSide(lr, lLines, 0, 1, 2);
      drawSide(rr, rLines, 3, 4, 5);
      y += rowH;
    }
    const bodyBottom = Math.max(y + 4, bodyTop + 125);
    const totalH = 7.5;
    pdf.rect(M, bodyTop, CW, bodyBottom - bodyTop);
    pdf.rect(M, bodyBottom, CW, totalH);
    for (let i = 1; i < xs.length; i++) {
      pdf.line(xs[i] ?? M, topY, xs[i] ?? M, bodyBottom + totalH);
    }
    pdf.setFont("times", "bold");
    pdf.setFontSize(9.5);
    pdf.text("Total", (xs[0] ?? M) + (cols[0] ?? 50) / 2, bodyBottom + 5, { align: "center" });
    pdf.text(amt(leftTotal), (xs[2] ?? M) + (cols[2] ?? 20) - 2, bodyBottom + 5, { align: "right" });
    pdf.text("Total", (xs[3] ?? M) + (cols[3] ?? 50) / 2, bodyBottom + 5, { align: "center" });
    pdf.text(amt(rightTotal), (xs[5] ?? M) + (cols[5] ?? 20) - 2, bodyBottom + 5, { align: "right" });
    return bodyBottom + totalH;
  };

  // Page 1: Receipts & Payments Account
  const rpLeft: TRow[] = [
    { label: "Opening Balance:", bold: true },
    { label: "Cash & Bank (Corpus Fund)", outer: amt(s.openingBalance), indent: true },
    { label: "" },
    { label: "To Monthly Maintenance", bold: true },
    { label: "Collected in Cash", inner: amt(L.cashMaintenance), indent: true },
    { label: "Collected in Bank / UPI", inner: amt(L.bankMaintenance), outer: amt(s.maintenanceCollected), indent: true, underlineInner: true },
    ...(s.otherReceipts > 0 ? [{ label: "" }, { label: "To Other Receipts", outer: amt(s.otherReceipts) }] : []),
  ];
  const annualCategories = Array.isArray(s.expenseCategories) ? s.expenseCategories : [];
  const annualTransactions = Array.isArray(s.transactions) ? s.transactions : [];
  const rpRight: TRow[] = [
    ...annualCategories.map((e) => ({ label: `By ${e.category}`, outer: amt(e.amount) })),
    ...(annualCategories.length === 0 ? [{ label: "No expenses recorded in period" }] : []),
    { label: "" },
    { label: "Closing Balance:", bold: true },
    { label: "Cash & Bank (Corpus Fund)", outer: amt(s.closingBalance), indent: true },
  ];
  const rpEnd = drawTAccount(`Receipts & Payments Account for the Period ${fromStr} to ${toStr}`, "RECEIPTS", "PAYMENTS", rpLeft, rpRight, L.receiptsTotal, L.paymentsTotal);
  drawSignatures(rpEnd, `Receipts & Payments Account (${fromStr} to ${toStr}) — Signatures`);

  // Page 2: Income & Expenditure Account
  pdf.addPage();
  const ieLeft: TRow[] = [
    ...annualCategories.map((e) => ({ label: `To ${e.category}`, outer: amt(e.amount) })),
    ...(L.surplus >= 0 ? [{ label: "" }, { label: "To Excess of Income Over Expenditure", outer: amt(L.surplus), bold: true }] : []),
  ];
  const ieRight: TRow[] = [
    { label: "By Monthly Maintenance", outer: amt(s.maintenanceCollected) },
    ...(s.otherReceipts > 0 ? [{ label: "By Other Receipts", outer: amt(s.otherReceipts) }] : []),
    ...(L.surplus < 0 ? [{ label: "" }, { label: "By Excess of Expenditure Over Income", outer: amt(Math.abs(L.surplus)), bold: true }] : []),
  ];
  const ieEnd = drawTAccount(`Income & Expenditure Account for the Period ${fromStr} to ${toStr}`, "EXPENDITURE", "INCOME", ieLeft, ieRight, L.ieTotal, L.ieTotal);
  drawSignatures(ieEnd, `Income & Expenditure Account (${fromStr} to ${toStr}) — Signatures`);

  // Page 3: Balance Sheet
  pdf.addPage();
  const bsLeft: TRow[] = [
    { label: "Corpus Fund (Opening Balance)", inner: amt(s.openingBalance), bold: true },
    {
      label: L.surplus >= 0 ? "Add: Excess of Income Over Expenditure" : "Less: Excess of Expenditure Over Income",
      inner: amt(Math.abs(L.surplus)),
      outer: amt(L.bsTotal),
      underlineInner: true,
    },
  ];
  const bsRight: TRow[] = [
    { label: "Cash & Bank Balance", bold: true },
    { label: "Closing Corpus Fund Balance", outer: amt(s.closingBalance), indent: true },
  ];
  const bsEnd = drawTAccount(`Balance Sheet as on ${toStr}`, "LIABILITIES", "ASSETS", bsLeft, bsRight, L.bsTotal, L.bsTotal);

  const noteY = bsEnd + 7;
  pdf.setFont("times", "bold");
  pdf.setFontSize(9);
  pdf.text("Notes to Accounts (For Quick Auditor Verification):", M, noteY);
  pdf.setFont("times", "normal");
  pdf.setFontSize(8.5);
  const notes = [
    `1. Maintenance Dues: Opening Outstanding Rs. ${amt(s.openingOutstanding)} | Billed Rs. ${amt(s.maintenanceBilled)} | Collected Rs. ${amt(s.maintenanceCollected)} | Closing Outstanding Rs. ${amt(s.outstandingDues)}.`,
    ...(s.closingAdvanceCredit !== undefined ? [`2. Advance Maintenance Credit: Opening Rs. ${amt(s.openingAdvanceCredit ?? 0)} | Closing Rs. ${amt(s.closingAdvanceCredit)}.`] : []),
    `3. Prepared by: ${report.prepared_email} | Status: ${report.status.toUpperCase()} | As of: ${dmy(s.asOf)}.`,
  ];
  let ny = noteY + 5;
  notes.forEach((line) => {
    const wrapped = pdf.splitTextToSize(line, CW) as string[];
    pdf.text(wrapped, M, ny);
    ny += wrapped.length * 4.2;
  });
  drawSignatures(Math.max(bsEnd, ny), `Balance Sheet as on ${toStr} — Signatures`);

  // Page 4+: Simple Transaction Ledger Annexure
  pdf.addPage();
  let y = Math.max(28, drawHeader(`Annexure: Simple Transaction Ledger (${fromStr} to ${toStr})`) + 2);
  const tCols = [22, 24, 62, 18, 30, 26];
  const tHead = ["Date", "Type / Flat", "Particulars", "Mode", "Reference", "Amount (Rs.)"];
  const drawLedgerRow = (cells: string[], isHead: boolean) => {
    const wrapped = cells.map((c, j) => pdf.splitTextToSize(c, (tCols[j] ?? 20) - 3) as string[]);
    const h = Math.max(6.5, Math.max(...wrapped.map((l) => l.length)) * 3.8 + 2.6);
    if (!isHead && y + h > 276) {
      pdf.addPage();
      y = Math.max(28, drawHeader(`Annexure: Simple Transaction Ledger (${fromStr} to ${toStr}) (Contd.)`) + 2);
      drawLedgerRow(tHead, true);
    }
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(isHead ? 0.35 : 0.2);
    pdf.rect(M, y, CW, h);
    pdf.setFont("times", isHead ? "bold" : "normal");
    pdf.setFontSize(8.5);
    let x = M;
    wrapped.forEach((lines, j) => {
      if (j > 0) pdf.line(x, y, x, y + h);
      const right = j === 5;
      pdf.text(lines, right ? x + (tCols[j] ?? 20) - 1.8 : x + 1.8, y + 4.3, { align: right ? "right" : "left" });
      x += tCols[j] ?? 20;
    });
    y += h;
  };
  drawLedgerRow(tHead, true);
  if (!annualTransactions.length) {
    drawLedgerRow(["-", "-", "No transactions recorded in this period.", "-", "-", "0"], false);
  } else {
    [...annualTransactions]
      .sort((a, b) => isoDateStr(a.date).localeCompare(isoDateStr(b.date)))
      .forEach((t) => {
        const kindLabel = t.kind === "Maintenance" ? "Maint." : t.kind || "-";
        drawLedgerRow([
          dmy(t.date) || "-",
          t.flat ? `${kindLabel} / ${t.flat}` : kindLabel,
          String(t.description || "").trim() || "-",
          (t.method || "-").toUpperCase(),
          t.reference || "-",
          amt(t.amount),
        ], false);
      });
  }

  stampFooters();
  return pdf.output("blob");
}
export function downloadReport(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}