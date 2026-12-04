import { describe, expect, it } from "vitest";
import { buildAuditLedger, buildPeriodLedger, buildSummaryStatement, reportFormat, reportCsv, reportFileName, reportPdf, reportPeriodLabel, type FinancialReport } from "./report-downloads";

const baseReport: FinancialReport = {
  id: "r1",
  period_type: "quarterly",
  period_start: "2026-04-01",
  period_end: "2026-07-01",
  generated_at: "2026-07-02T10:00:00Z",
  prepared_email: "treasurer@example.com",
  prepared_by: "u1",
  status: "prepared",
  submitted_at: null,
  secretary_reviewed_at: null,
  president_reviewed_at: null,
  approved_at: null,
  snapshot: {
    periodStart: "2026-04-01",
    periodEnd: "2026-07-01",
    asOf: "2026-07-02",
    basis: "Confirmed receipts and recorded expenses.",
    openingOutstanding: 3000,
    maintenanceBilled: 67500,
    maintenanceCollected: 60000,
    outstandingDues: 10500,
    otherReceipts: 0,
    totalIncome: 60000,
    totalExpenses: 42000,
    openingBalance: 100000,
    closingBalance: 118000,
    openingBalanceRecorded: true,
    expenseCategories: [
      { category: "Watchmen Salary", amount: 24000 },
      { category: "Water Bill", amount: 18000 },
    ],
    transactions: [
      { id: "t1", date: "2026-04-05", kind: "Maintenance", flat: "101", amount: 15000, method: "cash", reference: "RCP-1", description: "Apr 2026", accounting_month: "2026-04" },
      { id: "t2", date: "2026-04-06", kind: "Maintenance", flat: "102", amount: 45000, method: "upi", reference: "UTR123", description: "Apr 2026", accounting_month: "2026-04" },
    ],
  },
};

describe("CA audit ledger helpers", () => {
  it("splits maintenance receipts into cash vs bank/UPI and balances T-accounts", () => {
    const L = buildAuditLedger(baseReport.snapshot);
    expect(L.cashMaintenance).toBe(15000);
    expect(L.bankMaintenance).toBe(45000);
    expect(L.receiptsTotal).toBe(160000);
    expect(L.paymentsTotal).toBe(160000);
    expect(L.surplus).toBe(18000);
    expect(L.ieTotal).toBe(60000);
    expect(L.bsTotal).toBe(118000);
  });

  it("handles deficit in Income & Expenditure", () => {
    const deficit = buildAuditLedger({ ...baseReport.snapshot, totalIncome: 20000, totalExpenses: 35000, closingBalance: 85000 });
    expect(deficit.surplus).toBe(-15000);
    expect(deficit.ieTotal).toBe(35000);
    expect(deficit.bsTotal).toBe(85000);
  });

  it("formats monthly, quarterly, and annual labels and filenames", () => {
    expect(reportPeriodLabel(baseReport, 4)).toBe("Q1 (Apr–Jun 2026)");
    expect(reportFileName(baseReport, "pdf", "Labanya Enclave")).toBe("Labanya-Enclave-Financial-Summary-Q1-2026.pdf");
    expect(reportPeriodLabel({ ...baseReport, period_type: "monthly" })).toBe("April 2026");
    expect(reportPeriodLabel({ ...baseReport, period_type: "yearly" })).toBe("FY 2026-27");
    expect(reportFileName({ ...baseReport, period_type: "yearly" }, "csv", "Labanya Enclave")).toBe("Labanya-Enclave-Audit-Ledger-FY2026-27.csv");
  });

  it("exports CA-structured CSV with all three statements and ledger", () => {
    const csv = reportCsv({ ...baseReport, period_type: "yearly" }, "Labanya Enclave");
    expect(csv).toContain("RECEIPTS & PAYMENTS ACCOUNT");
    expect(csv).toContain("INCOME & EXPENDITURE ACCOUNT");
    expect(csv).toContain("BALANCE SHEET");
    expect(csv).toContain("TRANSACTION LEDGER");
    expect(csv).toContain("By Watchmen Salary");
  });

  it("uses CA format only for annual reports", () => {
    expect(reportFormat({ ...baseReport, period_type: "yearly" })).toBe("annual-audit");
    expect(reportFormat({ ...baseReport, period_type: "monthly" })).toBe("period-summary");
    expect(reportFormat(baseReport)).toBe("period-summary");
  });

  it("combines all flats and payment methods into one maintenance receipt", () => {
    const rows = buildSummaryStatement(baseReport.snapshot);
    const receipts = rows.filter((r) => r.label.startsWith("Maintenance collection"));
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.amount).toBe(60000);
    expect(rows.find((r) => r.label.startsWith("Total available"))?.amount).toBe(160000);
    expect(rows.find((r) => r.label.startsWith("Closing balance"))?.amount).toBe(118000);
  });

  it("preserves every expense particular and the frozen expense total", () => {
    const rows = buildSummaryStatement({ ...baseReport.snapshot, transactions: [
      ...baseReport.snapshot.transactions,
      { id: "e1", kind: "Expense", flat: null, date: "2026-04-10", accounting_month: "2026-04", amount: 24000, method: "bank", reference: "V-01", description: "Watchmen Salary: April salary" },
      { id: "e2", kind: "Expense", flat: null, date: "2026-04-11", accounting_month: "2026-04", amount: 18000, method: "bank", reference: "V-02", description: "Water Bill: Tanker supply" },
    ] });
    const details = rows.filter((r) => r.detail !== undefined);
    expect(details.map((r) => r.amount)).toEqual([24000, 18000]);
    expect(details[0]?.detail).toBe("10-04-2026 · V-01");
    expect(rows.find((r) => r.label === "Total expenses")?.amount).toBe(42000);
  });

  it("builds separate Cash In and Expenses ledger columns for monthly and quarterly reports", () => {
    const withExpense: FinancialReport = {
      ...baseReport,
      snapshot: {
        ...baseReport.snapshot,
        transactions: [
          ...baseReport.snapshot.transactions,
          { id: "e1", date: "2026-04-10", kind: "Expense", flat: null, amount: 12000, method: "upi", reference: "INV-9", description: "Water Bill", accounting_month: "2026-04" },
        ],
      },
    };
    const ledger = buildPeriodLedger(withExpense.snapshot);
    expect(ledger.totalCashIn).toBe(60000);
    expect(ledger.totalExpenses).toBe(12000);
    expect(ledger.rows[0]?.cashIn).toBe(15000);
    expect(ledger.rows[0]?.expense).toBeNull();
    expect(ledger.rows[2]?.cashIn).toBeNull();
    expect(ledger.rows[2]?.expense).toBe(12000);
    const csv = reportCsv(withExpense, "Labanya Enclave");
    expect(csv).toContain("TRANSACTION LEDGER (CASH IN & EXPENSES)");
    expect(csv).toContain("Cash In (INR)");
    expect(csv).toContain("Expenses (INR)");
  });

  it("handles legacy partial S0 demo snapshots and Firestore Timestamp dates without crashing", () => {
    const partialSnapshot = {
      asOf: "2026-11-30",
      openingBalance: 100000,
      maintenanceCollected: 9000,
      expensesTotal: 22500,
      closingBalance: 86500,
      totalBilled: 15000,
      totalOutstanding: 6000,
      transactions: [
        { date: "2026-11-05", kind: "receipt", description: "Flat 101", amount: 1500, method: "cash", reference: "RCP-1" },
        { date: "2026-11-06", kind: "expense", description: "Security", amount: 22500, method: "online", reference: null },
      ],
    } as unknown as FinancialReport["snapshot"];

    const legacyReport = {
      ...baseReport,
      period_type: "monthly",
      period_start: { toDate: () => new Date("2026-11-01T00:00:00Z") },
      period_end: { seconds: Math.floor(new Date("2026-12-01T00:00:00Z").getTime() / 1000) },
      snapshot: partialSnapshot,
    } as unknown as FinancialReport;

    const audit = buildAuditLedger(partialSnapshot);
    expect(audit.cashMaintenance).toBe(1500);
    expect(audit.bankMaintenance).toBe(7500);
    expect(audit.paymentsTotal).toBe(109000);

    const period = buildPeriodLedger(partialSnapshot);
    expect(period.totalCashIn).toBe(1500);
    expect(period.totalExpenses).toBe(22500);

    const summary = buildSummaryStatement(partialSnapshot);
    expect(summary.find((r) => r.label === "Total expenses")?.amount).toBe(22500);

    expect(reportPeriodLabel(legacyReport)).toBe("November 2026");
    expect(reportCsv(legacyReport, "SadanCloud Demo")).toContain("Security");
  });

  it("uses society fyStartMonth for yearly/quarterly labels, filenames, CSVs, and Balance Sheet deficits", () => {
    const janFy: FinancialReport = { ...baseReport, period_type: "yearly", period_start: "2026-01-01", period_end: "2027-01-01" };
    expect(reportPeriodLabel(janFy, 1)).toBe("FY 2026");
    expect(reportFileName(janFy, "pdf", "Ocean View", 1)).toBe("Ocean-View-Audit-Ledger-FY2026.pdf");
    expect(reportCsv(janFy, "Ocean View", 1)).toContain('"FY 2026"');

    const deficitAnnual: FinancialReport = {
      ...baseReport,
      period_type: "yearly",
      snapshot: { ...baseReport.snapshot, totalIncome: 20000, totalExpenses: 35000, closingBalance: 85000 },
    };
    const deficitCsv = reportCsv(deficitAnnual, "Labanya Enclave");
    expect(deficitCsv).toContain('"Less: Excess of Expenditure Over Income","15000"');
    expect(deficitCsv).not.toContain('"Less: Excess of Expenditure Over Income","-15000"');
  });

  it("reconciles legacy otherReceipts in buildPeriodLedger and handles Firestore timestamps cleanly", () => {
    const withOther = {
      ...baseReport.snapshot,
      otherReceipts: 5000,
      totalIncome: 65000,
      closingBalance: 165000,
    };
    const ledger = buildPeriodLedger(withOther);
    expect(ledger.totalCashIn).toBe(65000);
    expect(ledger.rows.some((r) => r.particulars === "Other Receipts" && r.cashIn === 5000)).toBe(true);
  });

  it("paginates period-summary and annual-audit PDFs cleanly even with 30+ expense items, long references, and blank descriptions", async () => {
    const manyExpenses = Array.from({ length: 32 }, (_, i) => ({
      id: `e-${i}`,
      date: "2026-04-10",
      kind: "Expense",
      flat: null,
      amount: 500,
      method: "bank",
      reference: `UTR-VERYLONGREFERENCE-${i}-9876543210`,
      description: i === 0 ? "" : `Vendor Payment #${i + 1} for maintenance works`,
      accounting_month: "2026-04",
    }));
    const manySummary: FinancialReport = {
      ...baseReport,
      snapshot: {
        ...baseReport.snapshot,
        basis: "Extended audit notes ".repeat(35),
        transactions: [...baseReport.snapshot.transactions, ...manyExpenses],
      },
    };
    const summaryBlob = await reportPdf(manySummary, "Labanya Enclave Apartment Owners Welfare Association", "Hyderabad", 4);
    expect(summaryBlob.size).toBeGreaterThan(1000);

    const manyCats = Array.from({ length: 30 }, (_, i) => ({ category: `Maintenance Category ${i + 1}`, amount: 1000 }));
    const heavyAnnual: FinancialReport = {
      ...manySummary,
      period_type: "yearly",
      snapshot: { ...manySummary.snapshot, expenseCategories: manyCats },
    };
    const auditBlob = await reportPdf(heavyAnnual, "Labanya Enclave Apartment Owners Welfare Association", "Hyderabad", 4);
    expect(auditBlob.size).toBeGreaterThan(1000);
  }, 15000);
});