import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, Send, Check, FileText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Notice } from "@/components/app-ui";
import { useConfirm } from "@/components/confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { listFinancialReports } from "@/lib/reports.functions";
import { buildAuditLedger, buildSummaryStatement, reportDuesRows, reportFormat, reportPeriod, reportPeriodLabel, reportPdf, reportCsv, downloadReport, reportFileName, type FinancialReport } from "@/lib/report-downloads";
import { fyStartOf, rupees, shortDate } from "@/lib/format";
import { rateForMonth } from "@/lib/billing-config";
import { useSessionRole } from "@/lib/session";

const reportsQuery = queryOptions({ queryKey: ["financial-reports"], queryFn: () => listFinancialReports(), retry: false });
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
  const { societyName } = useSessionRole();
  const { data: raw, refetch, isError } = useQuery(reportsQuery);
  const data = raw ?? { roles: [] as string[], reports: [] as unknown[], rates: [] as never[], associationName: null as string | null, societyCity: null as string | null };
  const reportOrgName = data.associationName || societyName;
  const treasurer = data.roles.includes("treasurer");
  const president = data.roles.includes("president");
  const secretary = data.roles.includes("secretary");
  const [type, setType] = useState<"monthly" | "quarterly" | "yearly">(mode);
  useEffect(() => { setType(mode); setSelectedId(null); }, [mode]);
  const reports = (data.reports as unknown as FinancialReport[]).filter((r) => r.period_type === type);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [year, setYear] = useState(String(fyStartOf(new Date(), rateForMonth(data.rates, new Date().toISOString().slice(0, 7)).fy_start_month)));
  const [quarter, setQuarter] = useState("0");
  const fyMonth = rateForMonth(data.rates, `${year}-12`).fy_start_month;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState<{ id: string; blob: Blob } | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const selected = reports.find((r) => r.id === selectedId);
  const ledger = selected ? buildAuditLedger(selected.snapshot) : null;

  if (isError) return null;
  async function prepare(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setPdf(null);
    try {
      const start =
        type === "monthly"
          ? `${month}-01`
          : type === "quarterly"
            ? quarterStartDate(Number(year), fyMonth, Number(quarter))
            : `${year}-${String(fyMonth).padStart(2, "0")}-01`;
      const { data: id, error: err } = await supabase.rpc("prepare_financial_report", { _type: type, _start: start });
      if (err) throw err;
      await refetch(); setSelectedId(id);
    } catch (caught) {
      const msg = caught && typeof caught === "object" && "message" in caught ? String(caught.message) : "";
      const periodIssue = /reporting period|Invalid report period|Invalid quarter/i.test(msg);
      setError(periodIssue || !msg
        ? "Could not prepare this report. Choose a current or previous month, quarter, or financial year."
        : `Could not prepare this report: ${msg}`);
    }
    finally { setBusy(false); }
  }
  async function transition(report: FinancialReport, action: "submit" | "review" | "approve" | "reject" | "withdraw") {
    setBusy(true); setError(""); setPdf(null);
    try {
      const { error: err } = await supabase.rpc("transition_financial_report", { _id: report.id, _action: action });
      if (err) throw err;
      await refetch();
    } catch { setError("This action could not be completed. Refresh and check the report status and your access."); }
    finally { setBusy(false); }
  }
  async function makePdf(report: FinancialReport) {
    setBusy(true); setError("");
    try { const blob = await reportPdf(report, reportOrgName, data.societyCity); setPdf({ id: report.id, blob }); downloadReport(new Blob([blob], { type: "application/pdf" }), reportFileName(report, "pdf", reportOrgName)); }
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
          <Button key={key} size="sm" variant={type === key ? "default" : "outline"} onClick={() => { setType(key); setSelectedId(null); setError(""); }}>{label}</Button>
        ))}
      </div>
    </div>
    {treasurer && <form onSubmit={prepare} className="mt-6 flex flex-wrap items-end gap-4 border-b border-border pb-6">
      {type === "monthly" ? (
        <div className="w-56"><Field label="Month" type="month" required value={month} onChange={(e) => setMonth(e.target.value)} /></div>
      ) : type === "quarterly" ? (
        <>
          <div className="w-40"><Field label="Financial year" type="number" min="1900" max="9998" required value={year} onChange={(e) => setYear(e.target.value)} /></div>
          <label className="block w-48 text-sm">
            <span className="font-medium text-foreground">Quarter</span>
            <select className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" value={quarter} onChange={(e) => setQuarter(e.target.value)}>
              {quarterOptions(fyMonth).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </>
      ) : (
        <div className="w-56"><Field label={`Financial year starting in ${new Date(2026, fyMonth - 1, 1).toLocaleString("en-IN", { month: "long" })}`} type="number" min="1900" max="9998" required value={year} onChange={(e) => setYear(e.target.value)} /></div>
      )}
      <Button disabled={busy} type="submit"><FileText />{busy ? "Please wait…" : "Prepare report"}</Button>
    </form>}
    {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
    <section className="mt-6">
      {!reports.length && <p className="py-8 text-muted-foreground">No reports yet.</p>}
      {reports.length > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr><th className="p-3">Period</th><th className="p-3">Prepared by</th><th className="p-3">Submitted</th><th className="p-3">Status</th><th className="p-3">Report</th></tr></thead><tbody>{reports.map((r) => <tr key={r.id} className="border-b border-border"><td className="p-3 whitespace-nowrap font-medium">{reportPeriodLabel(r, fyMonth)}<span className="block text-xs font-normal text-muted-foreground">{reportPeriod(r)}</span></td><td className="p-3 break-all">{r.prepared_email}</td><td className="p-3 whitespace-nowrap">{r.submitted_at ? shortDate(r.submitted_at) : "Not submitted"}</td><td className="p-3 capitalize">{r.status}</td><td className="p-3"><Button variant="outline" onClick={() => { setSelectedId(r.id); setPdf(null); }}>View</Button></td></tr>)}</tbody></table></div>}
    </section>
    {selected && ledger && <section className="mt-8 border-t border-border pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-xl font-bold">{reportPeriodLabel(selected, fyMonth)} ({reportPeriod(selected)})</h2><p className="mt-1 text-sm text-muted-foreground">Generated {shortDate(selected.generated_at)} · Prepared by {selected.prepared_email}</p><p className="mt-1 text-sm capitalize">{selected.status} · As of {selected.snapshot.asOf}</p></div>
        <div className="flex flex-wrap gap-2">
          {pdf?.id === selected.id ? <Button onClick={() => downloadReport(new Blob([pdf.blob], { type: "application/pdf" }), reportFileName(selected, "pdf", reportOrgName))}><Download />{selected.period_type === "yearly" ? "Download Audit PDF" : "Download Summary PDF"}</Button> : <Button variant="outline" disabled={busy} onClick={() => makePdf(selected)}><Download />{busy ? "Preparing…" : selected.period_type === "yearly" ? "Download Audit PDF" : "Download Summary PDF"}</Button>}
          <Button variant="outline" onClick={() => downloadReport(new Blob([reportCsv(selected, reportOrgName)], { type: "text/csv;charset=utf-8" }), reportFileName(selected, "csv", reportOrgName))}><FileSpreadsheet />Download spreadsheet</Button>
          {treasurer && selected.status === "prepared" && <Button disabled={busy} onClick={() => transition(selected, "submit")}><Send />Submit to President &amp; Secretary</Button>}
          {(president || secretary) && ["submitted", "reviewed"].includes(selected.status) && !(president ? selected.president_reviewed_at : selected.secretary_reviewed_at) && <Button variant="outline" disabled={busy} onClick={() => transition(selected, "review")}><Check />Mark reviewed</Button>}
          {president && selected.status === "reviewed" && selected.president_reviewed_at && <Button disabled={busy} onClick={async () => { if (await ask({ title: "Approve financial report?", description: "Once approved, this report is locked and cannot be removed.", confirmLabel: "Approve report" })) void transition(selected, "approve"); }}><Check />Approve report</Button>}
          {president && ["submitted", "reviewed"].includes(selected.status) && <Button variant="outline" disabled={busy} onClick={async () => { if (await ask({ title: "Reject financial report?", description: "This removes the report from Reports and Documents. The Treasurer can prepare a corrected one.", confirmLabel: "Reject report", destructive: true })) { setSelectedId(null); void transition(selected, "reject"); } }}><Trash2 />Reject report</Button>}
          {treasurer && selected.status !== "approved" && <Button variant="outline" disabled={busy} onClick={async () => { if (await ask({ title: "Withdraw financial report?", description: "This removes the unapproved report from Reports and Documents so you can prepare a corrected version.", confirmLabel: "Withdraw report", destructive: true })) { setSelectedId(null); void transition(selected, "withdraw"); } }}><Trash2 />Withdraw report</Button>}
          {confirmDialog}
        </div>
      </div>
      {reportFormat(selected) === "period-summary" ? <div className="mt-6">
        <h3 className="text-base font-semibold">{selected.period_type === "quarterly" ? "Quarterly" : "Monthly"} financial summary</h3>
        <table className="mt-3 w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr><th className="p-3">Particulars</th><th className="p-3 text-right">Amount</th></tr></thead><tbody>
          {[...buildSummaryStatement(selected.snapshot), { label: "Maintenance dues", emphasis: true }, ...reportDuesRows(selected.snapshot)].map((r, i) => <tr key={i} className={`border-b border-border ${r.emphasis ? "bg-muted/40 font-semibold" : ""}`}><td className="p-3 break-words">{r.label}{r.detail && <span className="mt-1 block text-xs font-normal text-muted-foreground">{r.detail}</span>}</td><td className="p-3 text-right whitespace-nowrap tabular-nums">{r.amount !== undefined ? rupees(r.amount) : ""}</td></tr>)}
        </tbody></table>
      </div> : <><div className="mt-6 space-y-6">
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
                {selected.snapshot.expenseCategories.length ? selected.snapshot.expenseCategories.map((e) => <p key={e.category} className="flex justify-between"><span>By {e.category}</span><span>{rupees(e.amount)}</span></p>) : <p className="text-muted-foreground">No expenses in this period.</p>}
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
      {selected.period_type === "yearly" && <><h3 className="mt-6 text-base font-semibold">4. Simple Transaction Ledger</h3><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-border text-muted-foreground"><tr>{["Date", "Type / flat", "Particulars", "Mode", "Reference", "Amount"].map((label) => <th key={label} className="p-3">{label}</th>)}</tr></thead><tbody>{selected.snapshot.transactions.map((t) => <tr key={t.id} className="border-b border-border"><td className="p-3 whitespace-nowrap">{t.date}</td><td className="p-3">{t.kind}{t.flat ? ` / ${t.flat}` : ""}</td><td className="p-3">{t.description}</td><td className="p-3 uppercase">{t.method}</td><td className="p-3 break-all">{t.reference ?? "—"}</td><td className="p-3 whitespace-nowrap">{rupees(t.amount)}</td></tr>)}</tbody></table></div></>}
    </section>}
  </section>;
}
