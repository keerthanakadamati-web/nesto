import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal, Notice } from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { FLAT_COLUMNS, parseFlatGrid, type ParsedRow } from "@/lib/flat-import";

export async function downloadFlatTemplate() {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet([[...FLAT_COLUMNS], ["101", "1st Floor", "Owner", "Ramesh Kumar", "", "9876543210", "P-01", "4", "TS09AB1234", "", "123412341234"], ["102", "1st Floor", "Tenant", "Sita Devi", "Anil Rao", "9876500000", "P-02", "2", "TS10CD5678", "HT-5521", "432143214321"]]);
  ws["!cols"] = FLAT_COLUMNS.map((c) => ({ wch: Math.max(14, c.length + 2) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Flats");
  XLSX.writeFile(wb, "Flats-Upload-Template.xlsx");
}

export function FlatExcelImport({ societyId, societyName, onClose, onDone }: { societyId: string; societyName: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState("");
  async function pick(file: File | undefined) {
    setError(""); setDone(""); setRows(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError("File is too big. Please keep it under 5 MB.");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0] ?? ""];
      if (!ws) return setError("The file has no sheet.");
      const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: "" });
      const parsed = parseFlatGrid(grid);
      if (!parsed.length) return setError("No flats found in the file.");
      setRows(parsed);
    } catch { setError("Could not read this file. Please use the template."); }
  }
  const bad = rows?.filter((r) => r.errors.length) ?? [];
  const good = rows?.filter((r) => !r.errors.length) ?? [];
  async function save() {
    setBusy(true); setError("");
    const { data, error: e } = await supabase.rpc("import_society_flats", { _society: societyId, _rows: good.map((r) => r.row) });
    setBusy(false);
    if (e) return setError(e.message);
    const d = data as { added: number; updated: number };
    setDone(`Saved: ${d.added} new flats added, ${d.updated} flats updated.${bad.length ? ` ${bad.length} rows skipped.` : ""}`);
    setRows(null); onDone();
  }
  return <Modal title={`Upload flats · ${societyName}`} onClose={onClose}>
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">1. Download the sample sheet. 2. Fill one row per flat. 3. Upload it here. Aadhaar is required; House Tax is optional. Flats already added are updated.</p>
      <Button variant="outline" className="w-full" onClick={() => void downloadFlatTemplate()}><Download className="h-4 w-4" />Download sample sheet</Button>
      <input type="file" accept=".xlsx,.xls,.csv" aria-label="Choose Excel file" onChange={(e) => void pick(e.target.files?.[0])} className="block w-full text-sm" />
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="ok">{done}</Notice>}
      {rows && <>
        <p className="text-sm"><b>{rows.length}</b> rows found · <span className="text-primary font-medium">{good.length} ready</span>{bad.length ? <> · <span className="text-destructive font-medium">{bad.length} with problems (will be skipped)</span></> : null}</p>
        <div className="max-h-64 overflow-auto rounded-lg border border-border">
          <table className="w-full text-xs"><thead className="bg-muted"><tr><th className="p-2 text-left">Row</th><th className="p-2 text-left">Flat</th><th className="p-2 text-left">Owner</th><th className="p-2 text-left">Status</th></tr></thead>
            <tbody>{rows.slice(0, 200).map((r) => <tr key={r.line} className="border-t border-border"><td className="p-2">{r.line}</td><td className="p-2">{r.row.flat_number}</td><td className="p-2">{r.row.owner_name}{r.row.occupancy === "tenant" ? ` (Tenant: ${r.row.tenant_name || "—"})` : ""}</td><td className={`p-2 ${r.errors.length ? "text-destructive" : "text-primary"}`}>{r.errors.length ? r.errors.join(", ") : "OK"}</td></tr>)}</tbody></table>
        </div>
        <Button className="w-full" disabled={busy || !good.length} onClick={() => void save()}><Upload className="h-4 w-4" />{busy ? "Saving…" : `Save ${good.length} flats`}</Button>
      </>}
    </div>
  </Modal>;
}
