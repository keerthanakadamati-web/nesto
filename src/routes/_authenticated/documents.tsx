import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { listFinancialReports } from "@/lib/reports.functions";
import { reportPdf, reportCsv, reportPeriod, downloadReport, reportFileName, type FinancialReport } from "@/lib/report-downloads";
import { shortDate } from "@/lib/format";
import { SocietyDocuments } from "@/components/society-documents";
const options = queryOptions({ queryKey: ["financial-reports"], queryFn: () => listFinancialReports().catch(() => ({ reports: [] as unknown[] })) });
export const Route = createFileRoute("/_authenticated/documents")({
  head: () => ({ meta: [
    { title: "Documents — NestInLedger" }, { name: "description", content: "Authorized Labanya Enclave financial documents and protected downloads." },
    { property: "og:title", content: "Documents — NestInLedger" }, { property: "og:description", content: "Society documents and financial reports for Labanya Enclave." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  component: DocumentsPage,
  errorComponent: () => <main className="p-8"><h1 className="text-2xl font-bold">Documents unavailable</h1><p className="mt-3 text-muted-foreground">Committee finance access is required.</p></main>,
});
function DocumentsPage() {
  const { data } = useSuspenseQuery(options);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reports = data.reports as unknown as FinancialReport[];
  const [tab, setTab] = useState<"monthly" | "yearly">("monthly");
  const shown = reports.filter((r) => (r.period_type === "yearly" ? "yearly" : "monthly") === tab);
  return <main className="min-h-screen px-4 py-8 md:px-10"><div className="mx-auto max-w-6xl"><p className="text-sm text-muted-foreground">LABANYA ENCLAVE</p><h1 className="mt-1 text-4xl font-bold">Documents</h1><SocietyDocuments />{reports.length > 0 && <><h2 className="mt-10 text-xl font-semibold">Financial reports</h2><div className="mt-3 inline-flex rounded-lg border border-border bg-muted p-1">{([["monthly", "Monthly reports"], ["yearly", "Annual reports"]] as const).map(([k, label]) => <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-md px-4 py-2 text-sm font-medium ${tab === k ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>{label} ({reports.filter((r) => (r.period_type === "yearly" ? "yearly" : "monthly") === k).length})</button>)}</div></>}{error && <p className="mt-3 text-destructive">{error}</p>}{reports.length > 0 && shown.length === 0 && <p className="py-6 text-muted-foreground">{tab === "yearly" ? "No annual reports yet." : "No monthly reports yet."}</p>}<div className="mt-4 divide-y divide-border">{shown.map((r) => <article key={r.id} className="flex flex-wrap items-center justify-between gap-4 py-5"><div><h3 className="font-semibold">{reportPeriod(r)}</h3><p className="text-sm text-muted-foreground">Generated {shortDate(r.generated_at)} · {r.prepared_email}</p><p className="text-sm capitalize">{r.status}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); setError(""); try { downloadReport(await reportPdf(r), reportFileName(r, "pdf")); } catch { setError("Could not create this document. Please try again."); } finally { setBusy(false); } }}>Download PDF</Button><Button variant="outline" onClick={() => downloadReport(new Blob([reportCsv(r)], { type: "text/csv;charset=utf-8" }), reportFileName(r, "csv"))}>Download spreadsheet</Button></div></article>)}</div></div></div></main>;
}