import { queryOptions, useQuery } from "@tanstack/react-query";
import { Component, useEffect, useState, type ReactNode } from "react";
import { addDoc, doc, getDoc, getDocs, collection, query, updateDoc, where } from "firebase/firestore";
import { Download, FileSpreadsheet, Send, Check, FileText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Notice } from "@/components/app-ui";
import { useConfirm } from "@/components/confirm-dialog";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { loadBillingConfiguration } from "@/lib/configuration";
import { isCommittee } from "@/lib/permissions";
import { maintenanceStatement, type BillingFlat, type BillingPayment } from "@/lib/maintenance";
import { buildAuditLedger, buildPeriodLedger, buildSummaryStatement, reportDuesRows, reportFormat, reportPeriod, reportPeriodLabel, reportPdf, reportCsv, downloadReport, reportFileName, type FinancialReport, type ReportSnapshot } from "@/lib/report-downloads";
import { fyRange, fyStartOf, rupees, shortDate } from "@/lib/format";
import { clampAccountingMonth, expenseAccountingMonth, MIN_ACCOUNTING_FY, MIN_ACCOUNTING_MONTH, societyDate } from "@/lib/accounting-date";
import { rateForMonth } from "@/lib/billing-config";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { societyCol, societyFundYearRef } from "@/lib/society-db";
import {
  canApproveFinancialReport,
  loadSocietyFinancialReports,
  loadSocietyHasSecretary,
  reportNeedsUserAction,
  transitionFinancialReport,
  type SocietyFinancialReport,
} from "@/lib/financial-reports";

class ReportViewErrorBoundary extends Component<
  { reportId: string; onClose: () => void; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { reportId: string }) {
    if (prevProps.reportId !== this.props.reportId && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <section className="mt-8 border-t border-border pt-6">
          <Notice tone="error">
            Could not display this report: {this.state.error.message || "Unexpected report format."}
          </Notice>
          <div className="mt-3">
            <Button variant="outline" onClick={this.props.onClose}>Close report</Button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

async function fetchFinancialReportsData() {
  const user = await getFirebaseUser();
  if (!user) throw new Error("Committee finance access required.");
  const { role, societyId } = await fetchUserRole(user.uid);
  if (!isCommittee(role)) throw new Error("Committee finance access required.");
  const db = getFirebaseFirestore();
  const [reports, config, socSnap, boardSnap, hasSecretary] = await Promise.all([
    loadSocietyFinancialReports(societyId),
    loadBillingConfiguration(societyId),
    societyId ? getDoc(doc(db, "societies", societyId)).catch(() => null) : Promise.resolve(null),
    societyId ? getDoc(doc(db, "society_board", societyId)).catch(() => null) : Promise.resolve(null),
    loadSocietyHasSecretary(societyId),
  ]);
  const socData = socSnap?.exists() ? socSnap.data() : null;
  const boardData = boardSnap?.exists() ? boardSnap.data() : null;
  return {
    reports,
    roles: role ? [role] : [],
    hasSecretary,
    rates: config.rates,
    associationName: (typeof boardData?.["association_name"] === "string" ? boardData["association_name"] : null) || (typeof socData?.["name"] === "string" ? socData["name"] : null),
    societyCity: typeof socData?.["city"] === "string" ? socData["city"] : null,
  };
}

const reportsQuery = queryOptions({ queryKey: ["financial-reports"], queryFn: fetchFinancialReportsData, retry: false });
const SHORT_M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function quarterStartDate(fyYear: number, fyMonth: number, qIndex: number) {
  const total = fyMonth - 1 + qIndex * 3;
  const y = fyYear + Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

function quarterOptions(fyMonth: number) {
  return [0, 1, 2, 3].map((q) => {
    const m1 = (fyMonth - 1 + q * 3) % 12;
    const m3 = (m1 + 2) % 12;
    return { value: String(q), label: `Q${q + 1} (${SHORT_M[m1]}–${SHORT_M[m3]})` };
  });
}

export function DashboardReports({ mode }: { mode: "monthly" | "yearly" }) {
  const { societyId, societyName, userId, email, role } = useSessionRole();
  const { data: raw, refetch, isError } = useQuery({
    ...reportsQuery,
    queryKey: ["financial-reports", societyId ?? "none"],
  });
  const data = raw ?? { roles: [] as string[], hasSecretary: false, reports: [] as SocietyFinancialReport[], rates: [] as never[], associationName: null as string | null, societyCity: null as string | null };
  const reportOrgName = data.associationName || societyName;
  const treasurer = data.roles.includes("treasurer");
  const president = data.roles.includes("president");
  const secretary = data.roles.includes("secretary");
  const [type, setType] = useState<"monthly" | "quarterly" | "yearly">(mode);
  useEffect(() => { setType(mode); setSelectedId(null); }, [mode]);
  const visibleAllReports = (data.reports as SocietyFinancialReport[]).filter(
    (r) =>
      r.status !== "rejected" &&
      r.status !== "withdrawn" &&
      (r.status !== "prepared" || treasurer || (Boolean(userId) && r.prepared_by === userId)) &&
      Array.isArray(r.snapshot?.transactions),
  );
  const reports = visibleAllReports.filter((r) => r.period_type === type);
  const pendingByType = {
    monthly: visibleAllReports.filter((r) => r.period_type === "monthly" && reportNeedsUserAction(r, role, userId, data.hasSecretary)).length,
    quarterly: visibleAllReports.filter((r) => r.period_type === "quarterly" && reportNeedsUserAction(r, role, userId, data.hasSecretary)).length,
    yearly: visibleAllReports.filter((r) => r.period_type === "yearly" && reportNeedsUserAction(r, role, userId, data.hasSecretary)).length,
  };
  const maxReportMonth = clampAccountingMonth(societyDate().slice(0, 7));
  const [month, setMonth] = useState(maxReportMonth);
  const currentReportFy = Math.max(MIN_ACCOUNTING_FY, fyStartOf(new Date(), rateForMonth(data.rates, maxReportMonth).fy_start_month));
  const [year, setYear] = useState(String(currentReportFy));
  const [quarter, setQuarter] = useState("0");
  const fyMonth = rateForMonth(data.rates, `${year}-12`).fy_start_month;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState<{ id: string; blob: Blob } | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const selected = reports.find((r) => r.id === selectedId);
  const ledger = selected ? buildAuditLedger(selected.snapshot) : null;

  if (isError) {
    return (
      <section className="mt-6 border-t border-border pt-6">
        <Notice tone="error">Could not load financial reports. Please refresh to try again.</Notice>
      </section>
    );
  }
  async function prepare(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setPdf(null);
    try {
    const start =
      type === "monthly"
        ? `${month}-01`
        : type === "quarterly"
          ? quarterStartDate(Number(year), fyMonth, Number(quarter))
          : `${year}-${String(fyMonth).padStart(2, "0")}-01`;
    const today = societyDate();
    const [sy = 2026, sm = 1] = start.split("-").map(Number);
    const monthsSpan = type === "monthly" ? 1 : type === "quarterly" ? 3 : 12;
    const endDate = new Date(Date.UTC(sy, sm - 1 + monthsSpan, 1));
    const periodEnd = endDate.toISOString().slice(0, 10);
    const asOfDate = new Date(endDate.getTime() - 86_400_000);
    const asOfRaw = asOfDate.toISOString().slice(0, 10);
    const asOf = asOfRaw < today ? asOfRaw : today;
    const asOfMonth = asOf.slice(0, 7);
    const startMonth = start.slice(0, 7);
    const endMonth = periodEnd.slice(0, 7);

    const db = getFirebaseFirestore();
    const user = await getFirebaseUser();
    const resolvedSocietyId = societyId ?? (user ? (await fetchUserRole(user.uid)).societyId : null);
    if (!resolvedSocietyId) throw new Error("No active society selected.");
    const [paySnap, expSnap, flatSnap, config] = await Promise.all([
      getDocs(query(collection(db, "payments"), where("society_id", "==", resolvedSocietyId))),
      getDocs(query(collection(db, "expenses"), where("society_id", "==", resolvedSocietyId))),
      getDocs(query(collection(db, "flats"), where("society_id", "==", resolvedSocietyId))),
      loadBillingConfiguration(resolvedSocietyId),
    ]);
    const reportFyMonth = rateForMonth(config.rates, start).fy_start_month;
    const reportFy = fyStartOf(new Date(Date.UTC(sy, sm - 1, 15)), reportFyMonth);
    const { from: fyFrom } = fyRange(reportFy, reportFyMonth);
    const [scopedOpeningSnap, legacyOpeningSnap] = await Promise.all([
      getDoc(societyFundYearRef(reportFy, resolvedSocietyId)).catch(() => null),
      resolvedSocietyId === "s1"
        ? getDoc(doc(db, "fund_years", String(reportFy))).catch(() => null)
        : Promise.resolve(null),
    ]);
    const openingSnap = scopedOpeningSnap?.exists() ? scopedOpeningSnap : legacyOpeningSnap;

    const flatsList = flatSnap.docs
      .filter((d) => belongsToSociety(d.data()["society_id"], resolvedSocietyId))
      .map((d) => {
        const fd = d.data();
        return {
          ...fd,
          id: d.id,
          billing_start: typeof fd["billing_start"] === "string" && fd["billing_start"].trim() ? fd["billing_start"] : "2025-01",
        } as unknown as BillingFlat & { flat_number?: string };
      });
    const flatById = new Map(flatsList.map((f) => [f.id, f]));
    const allPayments = paySnap.docs
      .filter((d) => belongsToSociety(d.data()["society_id"], resolvedSocietyId))
      .map((d) => ({ id: d.id, ...d.data() }) as unknown as BillingPayment & { id: string; method?: string; reference?: string | null });
    const confirmedPayments = allPayments.filter((p) => p.status === "confirmed");

    const allExpenses = expSnap.docs
      .filter((d) => belongsToSociety(d.data()["society_id"], resolvedSocietyId))
      .map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown>);
    const openingFundInitial = openingSnap?.exists() ? Number(openingSnap.data()["opening_balance"] ?? 0) : 0;

    const priorPayments = confirmedPayments
      .filter((p) => {
        const d = String(p.paid_on ?? "");
        return d >= fyFrom && d < start && d <= asOf;
      })
      .reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    const periodPayments = confirmedPayments.filter((p) => {
      const d = String(p.paid_on ?? "");
      return d >= start && d < periodEnd && d <= asOf;
    });
    const maintenanceCollected = periodPayments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);

    const expenseMonthOf = (ex: Record<string, unknown>) =>
      expenseAccountingMonth({
        expense_month: typeof ex["expense_month"] === "string" ? ex["expense_month"] : null,
        expense_date: String(ex["expense_date"] ?? ""),
      });
    const fyFromMonth = fyFrom.slice(0, 7);
    const priorExpenses = allExpenses
      .filter((ex) => {
        const m = expenseMonthOf(ex);
        return m.length >= 7 && m >= fyFromMonth && m < startMonth && m <= asOfMonth;
      })
      .reduce((sum, ex) => sum + Number(ex["amount"] ?? 0), 0);
    const periodExpenses = allExpenses.filter((ex) => {
      const m = expenseMonthOf(ex);
      return m >= startMonth && m < endMonth && m <= asOfMonth;
    });
    const totalExpenses = periodExpenses.reduce((sum, ex) => sum + Number(ex["amount"] ?? 0), 0);

    const otherReceipts = 0;
    const openingBalance = openingFundInitial + priorPayments - priorExpenses;
    const totalIncome = maintenanceCollected + otherReceipts;
    const closingBalance = openingBalance + totalIncome - totalExpenses;

    // Flat dues & advance credits across the period
    const prevMonthDate = new Date(Date.UTC(sy, sm - 2, 1));
    const prevMonth = prevMonthDate.toISOString().slice(0, 7);
    const rawLastPeriodMonth = new Date(Date.UTC(sy, sm - 1 + monthsSpan - 1, 1)).toISOString().slice(0, 7);
    const lastPeriodMonth = rawLastPeriodMonth < asOfMonth ? rawLastPeriodMonth : asOfMonth;
    const priorPaymentsOnly = confirmedPayments.filter((p) => String(p.paid_on ?? "") < start);
    const upToEndPayments = confirmedPayments.filter((p) => String(p.paid_on ?? "") < periodEnd && String(p.paid_on ?? "") <= asOf);

    let openingOutstanding = 0;
    let openingAdvanceCredit = 0;
    let outstandingDues = 0;
    let closingAdvanceCredit = 0;
    let maintenanceBilled = 0;

    for (const f of flatsList) {
      const openSt = maintenanceStatement(f, priorPaymentsOnly, prevMonth, config.rates, config.bills);
      const endSt = maintenanceStatement(f, upToEndPayments, lastPeriodMonth, config.rates, config.bills, asOf);
      openingOutstanding += Number(openSt.outstanding ?? 0);
      openingAdvanceCredit += Number(openSt.credit ?? 0);
      outstandingDues += Number(endSt.outstanding ?? 0);
      closingAdvanceCredit += Number(endSt.credit ?? 0);
      for (let i = 0; i < monthsSpan; i++) {
        const m = new Date(Date.UTC(sy, sm - 1 + i, 1)).toISOString().slice(0, 7);
        if (m > asOfMonth) break;
        const mSt = maintenanceStatement(f, upToEndPayments, m, config.rates, config.bills, asOf);
        maintenanceBilled += Number(mSt.billed ?? 0);
      }
    }

    const catMap = new Map<string, number>();
    for (const ex of periodExpenses) {
      const cat = String(ex["category"] ?? "Other") || "Other";
      catMap.set(cat, (catMap.get(cat) ?? 0) + Number(ex["amount"] ?? 0));
    }
    const expenseCategories = Array.from(catMap.entries()).map(([category, amount]) => ({ category, amount }));

    const transactions: ReportSnapshot["transactions"] = [
      ...periodPayments.map((p) => {
        const f = flatById.get(p.flat_id);
        return {
          id: p.id,
          date: String(p.paid_on ?? ""),
          kind: "Maintenance",
          flat: f?.flat_number ?? null,
          amount: Number(p.amount ?? 0),
          method: String(p.method ?? "upi"),
          reference: typeof (p as unknown as Record<string, unknown>)["reference"] === "string"
            ? String((p as unknown as Record<string, unknown>)["reference"])
            : null,
          description: `Maintenance — Flat ${f?.flat_number ?? ""}`.trim(),
          accounting_month: String(p.paid_on ?? "").slice(0, 7),
        };
      }),
      ...periodExpenses.map((ex) => ({
        id: String(ex["id"] ?? ""),
        date: String(ex["expense_date"] || ex["expense_month"] || start),
        kind: "Expense",
        flat: null,
        amount: Number(ex["amount"] ?? 0),
        method: String(ex["method"] || ex["payment_method"] || "bank"),
        reference: typeof ex["reference"] === "string" && ex["reference"].trim() ? ex["reference"].trim() : null,
        description: String(ex["description"] || ex["category"] || "Expense"),
        accounting_month: expenseMonthOf(ex),
      })),
    ].sort((a, b) => a.date.localeCompare(b.date));

    const snapshot: ReportSnapshot = {
      periodStart: start,
      periodEnd,
      asOf,
      basis: "Cash receipts and approved expenses; maintenance dues tracked separately per flat.",
      openingOutstanding,
      maintenanceBilled,
      maintenanceCollected,
      outstandingDues,
      otherReceipts,
      totalIncome,
      totalExpenses,
      openingBalance,
      closingBalance,
      openingBalanceRecorded: Boolean(openingSnap?.exists()),
      openingAdvanceCredit,
      closingAdvanceCredit,
      expenseCategories,
      transactions,
    };

    const now = new Date().toISOString();
    const ref = await addDoc(societyCol("financial_reports", resolvedSocietyId), {
      ...(resolvedSocietyId ? { society_id: resolvedSocietyId } : {}),
      period_type: type,
      period_start: start,
      period_end: periodEnd,
      status: "prepared",
      prepared_by: user?.uid ?? "",
      prepared_email: user?.email ?? "",
      generated_at: now,
      submitted_at: null,
      secretary_reviewed_at: null,
      president_reviewed_at: null,
      approved_at: null,
      snapshot,
    });
    await refetch(); setSelectedId(ref.id);
    } catch (caught) {
      const msg = caught && typeof caught === "object" && "message" in caught ? String(caught.message) : "";
      setError(msg ? `Could not prepare this report: ${msg}` : "Could not prepare this report.");
    }
    finally { setBusy(false); }
  }
  async function transition(report: SocietyFinancialReport, action: "submit" | "review" | "approve" | "reject" | "withdraw") {
    setBusy(true); setError(""); setPdf(null);
    try {
      const resolvedSocId = societyId ?? (userId ? (await fetchUserRole(userId)).societyId : null);
      await transitionFinancialReport(report, action, {
        role,
        userId,
        email,
        societyId: resolvedSocId,
        fyMonth,
      });
      await refetch();
    } catch { setError("This action could not be completed. Refresh and check the report status and your access."); }
    finally { setBusy(false); }
  }
  async function makePdf(report: FinancialReport) {
    setBusy(true); setError("");
    const reportFy = rateForMonth(data.rates, String(report.period_start ?? "").slice(0, 7)).fy_start_month;
    try { const blob = await reportPdf(report, reportOrgName, data.societyCity, reportFy); setPdf({ id: report.id, blob }); downloadReport(new Blob([blob], { type: "application/pdf" }), reportFileName(report, "pdf", reportOrgName, reportFy)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Could not create the PDF. Please try again."); }
    finally { setBusy(false); }
  }
  return <section className="mt-6 border-t border-border pt-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-display text-xl font-semibold tracking-tight">{type === "yearly" ? "Annual CA audit reports" : "Financial reports"}</h2>
      </div>
      <div className="flex flex-wrap gap-2">
        {([["monthly", "Monthly"], ["quarterly", "Quarterly"], ["yearly", "Annual"]] as const).map(([key, label]) => (
          <Button key={key} size="sm" variant={type === key ? "default" : "outline"} onClick={() => { setType(key); setSelectedId(null); setError(""); }}>
            {label}{pendingByType[key] > 0 ? ` (${pendingByType[key]})` : ""}
          </Button>
        ))}
      </div>
    </div>
    {treasurer && <form onSubmit={prepare} className="mt-6 flex flex-wrap items-end gap-4 border-b border-border pb-6">
      {type === "monthly" ? (
        <div className="w-56"><Field label="Month" type="month" min={MIN_ACCOUNTING_MONTH} max={maxReportMonth} required value={month} onChange={(e) => { if (e.target.value) setMonth(clampAccountingMonth(e.target.value, maxReportMonth)); }} /></div>
      ) : type === "quarterly" ? (
        <>
          <div className="w-40"><Field label="Financial year" type="number" min={String(MIN_ACCOUNTING_FY)} max={String(currentReportFy)} required value={year} onChange={(e) => setYear(e.target.value)} /></div>
          <label className="block w-48 text-sm">
            <span className="font-medium text-foreground">Quarter</span>
            <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={quarter} onChange={(e) => setQuarter(e.target.value)}>
              {quarterOptions(fyMonth).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </>
      ) : (
        <div className="w-56"><Field label={`Financial year starting in ${new Date(2026, fyMonth - 1, 1).toLocaleString("en-IN", { month: "long" })}`} type="number" min={String(MIN_ACCOUNTING_FY)} max={String(currentReportFy)} required value={year} onChange={(e) => setYear(e.target.value)} /></div>
      )}
      <Button disabled={busy} type="submit"><FileText />{busy ? "Please wait…" : "Prepare report"}</Button>
    </form>}
    {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
    <section className="mt-6">
      {!reports.length && <p className="py-8 text-muted-foreground">No reports yet.</p>}
      {reports.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr><th className="p-3">Period</th><th className="p-3">Prepared by</th><th className="p-3">Submitted</th><th className="p-3">Status</th><th className="p-3">Report</th></tr></thead><tbody>{reports.map((r) => <tr key={r.id} className="border-b border-border"><td className="p-3 whitespace-nowrap font-medium">{reportPeriodLabel(r, fyMonth)}<span className="block text-xs font-normal text-muted-foreground">{reportPeriod(r)}</span></td><td className="p-3 break-all">{r.prepared_email}</td><td className="p-3 whitespace-nowrap">{r.submitted_at ? shortDate(r.submitted_at) : "Not submitted"}</td><td className="p-3 capitalize">{r.status}</td><td className="p-3"><Button variant="outline" onClick={() => { setSelectedId(r.id); setPdf(null); }}>View</Button></td></tr>)}</tbody></table></div>}
    </section>
    {selected && ledger && <ReportViewErrorBoundary reportId={selected.id} onClose={() => setSelectedId(null)}><section className="mt-8 border-t border-border pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-xl font-bold">{reportPeriodLabel(selected, fyMonth)} ({reportPeriod(selected)})</h2><p className="mt-1 text-sm text-muted-foreground">Generated {shortDate(selected.generated_at)} · Prepared by {selected.prepared_email}</p><p className="mt-1 text-sm capitalize">{selected.status} · As of {selected.snapshot.asOf}</p></div>
        <div className="flex flex-wrap gap-2">
          {pdf?.id === selected.id ? <Button onClick={() => downloadReport(new Blob([pdf.blob], { type: "application/pdf" }), reportFileName(selected, "pdf", reportOrgName, rateForMonth(data.rates, String(selected.period_start ?? "").slice(0, 7)).fy_start_month))}><Download />{selected.period_type === "yearly" ? "Download Audit PDF" : "Download Summary PDF"}</Button> : <Button variant="outline" disabled={busy} onClick={() => makePdf(selected)}><Download />{busy ? "Preparing…" : selected.period_type === "yearly" ? "Download Audit PDF" : "Download Summary PDF"}</Button>}
          <Button variant="outline" onClick={() => {
            const reportFy = rateForMonth(data.rates, String(selected.period_start ?? "").slice(0, 7)).fy_start_month;
            downloadReport(new Blob([reportCsv(selected, reportOrgName, reportFy)], { type: "text/csv;charset=utf-8" }), reportFileName(selected, "csv", reportOrgName, reportFy));
          }}><FileSpreadsheet />Download spreadsheet</Button>
          {treasurer && selected.status === "prepared" && <Button disabled={busy} onClick={() => transition(selected, "submit")}><Send />Submit to President &amp; Secretary</Button>}
          {(president || secretary) && ["submitted", "reviewed"].includes(selected.status) && selected.prepared_by !== userId && !(president ? selected.president_reviewed_at : selected.secretary_reviewed_at) && <Button variant="outline" disabled={busy} onClick={() => transition(selected, "review")}><Check />Mark reviewed</Button>}
          {canApproveFinancialReport(selected, role, userId, data.hasSecretary) && <Button disabled={busy} onClick={async () => { if (await ask({ title: "Approve financial report?", description: "Once approved, this report is locked and cannot be removed.", confirmLabel: "Approve report" })) void transition(selected, "approve"); }}><Check />Approve report</Button>}
          {president && selected.status === "reviewed" && Boolean(selected.president_reviewed_at) && data.hasSecretary && !selected.secretary_reviewed_at && selected.prepared_by !== userId && <span className="self-center text-xs font-medium text-muted-foreground">Waiting for Secretary review before approval</span>}
          {president && ["submitted", "reviewed"].includes(selected.status) && selected.prepared_by !== userId && <Button variant="outline" disabled={busy} onClick={async () => { if (await ask({ title: "Reject financial report?", description: "This removes the report from Reports and Documents. The Treasurer can prepare a corrected one.", confirmLabel: "Reject report", destructive: true })) { setSelectedId(null); void transition(selected, "reject"); } }}><Trash2 />Reject report</Button>}
          {treasurer && selected.status !== "approved" && <Button variant="outline" disabled={busy} onClick={async () => { if (await ask({ title: "Withdraw financial report?", description: "This removes the unapproved report from Reports and Documents so you can prepare a corrected version.", confirmLabel: "Withdraw report", destructive: true })) { setSelectedId(null); void transition(selected, "withdraw"); } }}><Trash2 />Withdraw report</Button>}
          {confirmDialog}
        </div>
      </div>
      {reportFormat(selected) === "period-summary" ? (() => {
        const periodLedger = buildPeriodLedger(selected.snapshot);
        return (
          <div className="mt-6 space-y-6">
            <div>
              <h3 className="text-base font-semibold">{selected.period_type === "quarterly" ? "Quarterly" : "Monthly"} financial summary</h3>
              <table className="mt-3 w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr><th className="p-3">Particulars</th><th className="p-3 text-right">Amount</th></tr></thead><tbody>
                {[...buildSummaryStatement(selected.snapshot), { label: "Maintenance dues", emphasis: true }, ...reportDuesRows(selected.snapshot)].map((r, i) => <tr key={i} className={`border-b border-border ${r.emphasis ? "bg-muted/40 font-semibold" : ""}`}><td className="p-3 break-words">{r.label}{r.detail && <span className="mt-1 block text-xs font-normal text-muted-foreground">{r.detail}</span>}</td><td className="p-3 text-right whitespace-nowrap tabular-nums">{r.amount !== undefined ? rupees(r.amount) : ""}</td></tr>)}
              </tbody></table>
            </div>
            <div>
              <h3 className="text-base font-semibold">Transaction Ledger (Cash In &amp; Expenses)</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">Particulars</th>
                      <th className="p-3">Mode / Ref</th>
                      <th className="p-3 text-right">Cash In</th>
                      <th className="p-3 text-right">Expenses</th>
                      <th className="p-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-border bg-muted/30 font-semibold">
                      <td className="p-3 whitespace-nowrap">{shortDate(selected.period_start)}</td>
                      <td className="p-3" colSpan={2}>Opening Balance (Corpus Fund)</td>
                      <td className="p-3 text-right tabular-nums">—</td>
                      <td className="p-3 text-right tabular-nums">—</td>
                      <td className="p-3 text-right whitespace-nowrap tabular-nums">{rupees(periodLedger.openingBalance)}</td>
                    </tr>
                    {periodLedger.rows.length === 0 ? (
                      <tr className="border-b border-border">
                        <td className="p-3 text-muted-foreground" colSpan={6}>No transactions recorded in this period.</td>
                      </tr>
                    ) : periodLedger.rows.map((row) => (
                      <tr key={row.id} className="border-b border-border">
                        <td className="p-3 whitespace-nowrap">{shortDate(row.date)}</td>
                        <td className="p-3">
                          {row.particulars}
                          {row.flat ? <span className="block text-xs text-muted-foreground">Flat {row.flat}</span> : null}
                        </td>
                        <td className="p-3 text-xs text-muted-foreground">
                          {row.mode || "—"}{row.reference ? ` · ${row.reference}` : ""}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap font-medium text-sage-deep tabular-nums">
                          {row.cashIn !== null ? rupees(row.cashIn) : "—"}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap font-medium text-destructive tabular-nums">
                          {row.expense !== null ? rupees(row.expense) : "—"}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap tabular-nums">{rupees(row.balance)}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      <td className="p-3" colSpan={3}>Totals / Closing Balance</td>
                      <td className="p-3 text-right whitespace-nowrap text-sage-deep tabular-nums">{rupees(periodLedger.totalCashIn)}</td>
                      <td className="p-3 text-right whitespace-nowrap text-destructive tabular-nums">{rupees(periodLedger.totalExpenses)}</td>
                      <td className="p-3 text-right whitespace-nowrap tabular-nums">{rupees(periodLedger.closingBalance)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })() : <><div className="mt-6 space-y-6">
        <div>
          <h3 className="text-base font-semibold">1. Receipts &amp; Payments Account</h3>
          <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-border p-4 text-sm">
              <p className="border-b border-border pb-2 font-semibold">Receipts</p>
              <div className="mt-2 space-y-1.5">
                <p className="flex justify-between"><span>Opening Balance (Corpus Fund)</span><span>{rupees(selected.snapshot.openingBalance)}</span></p>
                <p className="flex justify-between text-muted-foreground"><span>Maintenance — Cash</span><span>{rupees(ledger.cashMaintenance)}</span></p>
                <p className="flex justify-between text-muted-foreground"><span>Maintenance — Bank / UPI</span><span>{rupees(ledger.bankMaintenance)}</span></p>
                {selected.snapshot.otherReceipts > 0 && <p className="flex justify-between"><span>Other Receipts</span><span>{rupees(selected.snapshot.otherReceipts)}</span></p>}
              </div>
              <p className="mt-3 flex justify-between border-t border-border pt-2 font-semibold"><span>Total Receipts</span><span>{rupees(ledger.receiptsTotal)}</span></p>
            </div>
            <div className="rounded-lg border border-border p-4 text-sm">
              <p className="border-b border-border pb-2 font-semibold">Payments</p>
              <div className="mt-2 space-y-1.5">
                {(selected.snapshot.expenseCategories ?? []).length ? (selected.snapshot.expenseCategories ?? []).map((e) => <p key={e.category} className="flex justify-between"><span>By {e.category}</span><span>{rupees(e.amount)}</span></p>) : <p className="text-muted-foreground">No expenses in this period.</p>}
                <p className="flex justify-between pt-1 font-medium"><span>Closing Balance (Corpus Fund)</span><span>{rupees(selected.snapshot.closingBalance)}</span></p>
              </div>
              <p className="mt-3 flex justify-between border-t border-border pt-2 font-semibold"><span>Total Payments</span><span>{rupees(ledger.paymentsTotal)}</span></p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border p-4 text-sm">
            <p className="border-b border-border pb-2 font-semibold">2. Income &amp; Expenditure Account</p>
            <div className="mt-2 space-y-1.5">
              <p className="flex justify-between"><span>Total Income</span><span>{rupees(selected.snapshot.totalIncome)}</span></p>
              <p className="flex justify-between"><span>Total Expenditure</span><span>{rupees(selected.snapshot.totalExpenses)}</span></p>
              <p className="mt-2 flex justify-between border-t border-border pt-2 font-semibold"><span>{ledger.surplus >= 0 ? "Excess of Income Over Expenditure" : "Excess of Expenditure Over Income"}</span><span>{rupees(Math.abs(ledger.surplus))}</span></p>
            </div>
          </div>
          <div className="rounded-lg border border-border p-4 text-sm">
            <p className="border-b border-border pb-2 font-semibold">3. Balance Sheet (Fund Position)</p>
            <div className="mt-2 space-y-1.5">
              <p className="flex justify-between"><span>Corpus Fund (Opening)</span><span>{rupees(selected.snapshot.openingBalance)}</span></p>
              <p className="flex justify-between"><span>{ledger.surplus >= 0 ? "Add: Surplus" : "Less: Deficit"}</span><span>{rupees(Math.abs(ledger.surplus))}</span></p>
              <p className="mt-2 flex justify-between border-t border-border pt-2 font-semibold"><span>Closing Cash &amp; Bank Balance</span><span>{rupees(ledger.bsTotal)}</span></p>
            </div>
          </div>
        </div>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">Outstanding dues: {rupees(selected.snapshot.outstandingDues)} (Opening {rupees(selected.snapshot.openingOutstanding)} · Billed {rupees(selected.snapshot.maintenanceBilled)} · Collected {rupees(selected.snapshot.maintenanceCollected)}).</p>
      </>}
      <div className="mt-5 space-y-1 text-sm"><p>Secretary review: {selected.secretary_reviewed_at ? shortDate(selected.secretary_reviewed_at) : "Not reviewed"}</p><p>President review: {selected.president_reviewed_at ? shortDate(selected.president_reviewed_at) : "Not reviewed"}</p><p>Approval: {selected.approved_at ? shortDate(selected.approved_at) : "Not approved"}</p></div>
      {selected.period_type === "yearly" && <><h3 className="mt-6 text-base font-semibold">4. Simple Transaction Ledger</h3><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr>{["Date", "Type / flat", "Particulars", "Mode", "Reference", "Amount"].map((label) => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{(selected.snapshot.transactions ?? []).map((t, idx) => <tr key={t.id || `tx-${idx}`} className="border-b border-border"><td className="p-3 whitespace-nowrap">{t.date}</td><td className="p-3">{t.kind}{t.flat ? ` / ${t.flat}` : ""}</td><td className="p-3">{t.description}</td><td className="p-3 uppercase">{t.method}</td><td className="p-3 break-all">{t.reference ?? "—"}</td><td className="p-3 whitespace-nowrap">{rupees(t.amount)}</td></tr>)}</tbody></table></div></>}
    </section></ReportViewErrorBoundary>}
  </section>;
}
