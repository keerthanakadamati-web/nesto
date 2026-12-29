import { useState } from "react";
import { Eye, EyeOff, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FlatExcelExportModal } from "@/components/flat-excel-export-modal";
import type { FlatExportRecord } from "@/lib/flat-excel-export";
import { revealSocietyAadhaarBatch } from "@/lib/crypto.functions";
import { logSecurityEventClient } from "@/lib/security-client";
import { useSessionRole } from "@/lib/session";
import { loadSocietyDocs } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";

// President-only: full Aadhaar reveal and complete/column-selectable flat register download.
export type RegisterRow = { id: string; flat_number: string; floor: string | null; resident_name: string; mobile: string; owner_email: string | null; occupancy: string; members_count?: number | null; tenant_name: string | null; tenant_phone: string | null; tenant_email: string | null; parking_slot: string | null; vehicle_type: string | null; vehicle_numbers: string | null; house_tax_number: string | null; aadhaar_number: string | null };

async function fetchRegister(societyId: string | null) {
  if (!societyId) return [];
  const docs = await loadSocietyDocs("flats", societyId, { fromServer: true });
  return docs
    .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
    .map((d) => ({ id: d.id, ...d.data() }) as unknown as RegisterRow)
    .sort((a, b) => String(a.flat_number ?? "").localeCompare(String(b.flat_number ?? ""), undefined, { numeric: true }));
}

export function PresidentFlatTools({ onReveal, hero = false }: { onReveal: (map: Record<string, string> | null) => void; hero?: boolean }) {
  const { societyId } = useSessionRole();
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exportRows, setExportRows] = useState<FlatExportRecord[] | null>(null);
  const triggerClass = hero ? "border-white/25 bg-white/15 text-white hover:bg-white/25 hover:text-white" : "";

  async function toggle() {
    if (shown) { onReveal(null); setShown(false); return; }
    if (!societyId) return;
    setBusy(true); setError("");
    try {
      const { aadhaarByFlatId } = await revealSocietyAadhaarBatch({ data: { societyId } });
      onReveal(aadhaarByFlatId);
      setShown(true);
    }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function openExport() {
    setBusy(true); setError("");
    try {
      const [rows, revealed] = await Promise.all([
        fetchRegister(societyId),
        societyId ? revealSocietyAadhaarBatch({ data: { societyId } }).catch(() => ({ aadhaarByFlatId: {} as Record<string, string> })) : Promise.resolve({ aadhaarByFlatId: {} as Record<string, string> }),
      ]);
      void logSecurityEventClient({
        eventType: "register_exported",
        societyId,
        detail: `Prepared flat register export (${rows.length} flats)`,
      });
      setExportRows(
        rows.map((r) => ({
          flat_number: r.flat_number,
          owner_name: r.resident_name,
          floor: r.floor,
          mobile: r.mobile,
          owner_email: r.owner_email,
          occupancy: r.occupancy,
          members_count: r.members_count ?? null,
          tenant_name: r.tenant_name,
          tenant_phone: r.tenant_phone,
          tenant_email: r.tenant_email,
          parking_slot: r.parking_slot,
          vehicle_type: r.vehicle_type,
          vehicle_numbers: r.vehicle_numbers,
          house_tax_number: r.house_tax_number,
          aadhaar_number: revealed.aadhaarByFlatId[r.id] ?? r.aadhaar_number,
        })),
      );
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Button variant="outline" className={triggerClass} disabled={busy} onClick={toggle}>{shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{shown ? "Hide full Aadhaar" : "Show full Aadhaar"}</Button>
    <Button variant="outline" className={triggerClass} disabled={busy} onClick={openExport}><Download className="h-4 w-4" />Download flat register</Button>
    {error && <p className="w-full text-sm text-destructive">{error}</p>}
    {exportRows && (
      <FlatExcelExportModal
        title="Download flat register (Excel)"
        sheetName="Flat Register"
        fileName={`Flat_Register_${new Date().toISOString().slice(0, 10)}.xlsx`}
        rows={exportRows}
        onClose={() => setExportRows(null)}
      />
    )}
  </div>;
}
