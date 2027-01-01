import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Check, Copy, Download, ExternalLink, Loader2, MessageCircle, X } from "lucide-react";
import { collection, doc, getDoc, getDocs, getDocsFromServer, query, updateDoc, where } from "firebase/firestore";
import { Notice, Panel } from "@/components/app-ui";
import { FlatExcelExportModal } from "@/components/flat-excel-export-modal";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { loadSocietyDocs } from "@/lib/society-db";
import { canApproveFlatRegistration, canDecideModule } from "@/lib/permissions";
import { findDuplicateRegistrationGroups, maskAadhaar, normalizeFlatKey, whatsappInvite } from "@/lib/flat-registration";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import { useServerFn } from "@tanstack/react-start";
import { approveFlatRegistration } from "@/lib/residents.functions";
import type { FlatRegistrationRow } from "@/lib/db-types";

type Row = FlatRegistrationRow;

export function FlatRegistrations({
  mode = "all",
  onApproved,
}: {
  mode?: "all" | "approvals";
  onApproved?: () => void | Promise<void>;
} = {}) {
  const { role, userId } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const visible = role === "president" || role === "secretary" || role === "admin";
  const canImport = canApproveFlatRegistration(role);
  const [rows, setRows] = useState<Row[]>([]);
  const [existingFlatKeys, setExistingFlatKeys] = useState<Set<string>>(() => new Set());
  const [proposalCount, setProposalCount] = useState(0);
  const [society, setSociety] = useState<{ slug: string; name: string } | null>(null);
  const approve = useServerFn(approveFlatRegistration);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const load = useCallback(async () => {
    try {
      const db = getFirebaseFirestore();
      const user = await getFirebaseUser();
      const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
      if (!societyId) {
        setSociety(null);
        setRows([]);
        setProposalCount(0);
        return;
      }
      const socSnap = await getDoc(doc(db, "societies", societyId));
      if (socSnap.exists()) {
        const sd = socSnap.data();
        setSociety({ slug: String(sd["slug"] ?? ""), name: String(sd["name"] ?? "") });
      } else {
        setSociety(null);
      }
      const regQuery = query(collection(db, "flat_registrations"), where("society_id", "==", societyId));
      const [regSnap, flatDocs, propSnap] = await Promise.all([
        getDocsFromServer(regQuery).catch(() => getDocs(regQuery)),
        loadSocietyDocs("flats", societyId, { fromServer: true }).catch(() => []),
        mode === "approvals"
          ? getDocs(query(collection(db, "change_proposals"), where("society_id", "==", societyId))).catch(() => null)
          : Promise.resolve(null),
      ]);
      setExistingFlatKeys(
        new Set(
          flatDocs
            .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
            .map((d) => normalizeFlatKey(d.data()["flat_number"]))
            .filter(Boolean),
        ),
      );
      const list = regSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as unknown as Row)
        .filter((r) => belongsToSociety(r.society_id, societyId))
        .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
        .slice(0, 500);
      setRows(list);
      if (propSnap && role) {
        const pendingProposals = propSnap.docs.filter((d) => {
          const data = d.data();
          if (data["status"] !== "pending") return false;
          if (!belongsToSociety(data["society_id"], societyId)) return false;
          if (role === "president") {
            return canDecideModule("president", String(data["module"] ?? "")) && String(data["submitted_by"] ?? "") !== userId;
          }
          if (role === "secretary") {
            return canDecideModule("secretary", String(data["module"] ?? "")) && String(data["submitted_by"] ?? "") !== userId;
          }
          return false;
        }).length;
        setProposalCount(pendingProposals);
      } else {
        setProposalCount(0);
      }
    } catch (e) {
      setRows([]);
      setMsg({ tone: "error", text: e instanceof Error ? e.message : "Could not load flat details submissions." });
    }
  }, [role, mode, userId]);
  useEffect(() => {
    if (!visible) return;
    void load();
    const onChanged = () => void load();
    window.addEventListener("registrations-changed", onChanged);
    window.addEventListener("approvals-changed", onChanged);
    return () => {
      window.removeEventListener("registrations-changed", onChanged);
      window.removeEventListener("approvals-changed", onChanged);
    };
  }, [visible, load]);
  if (!visible) return null;
  const configuredOrigin = import.meta.env["VITE_PUBLIC_APP_URL"]?.replace(/\/+$/, "");
  const origin = configuredOrigin || (typeof window !== "undefined" ? window.location.origin : "https://sadan.cloud");
  const localPath = society?.slug ? `/onboard/${society.slug}` : "";
  const link = localPath ? `${origin}${localPath}` : "";
  const pending = rows.filter((r) => r.status === "pending");
  const importedRows = rows.filter((r) => r.status === "imported");
  const duplicateGroups = findDuplicateRegistrationGroups(rows);
  const uniqueImported = new Set(
    importedRows.map((r) => normalizeFlatKey(r.flat_number)).filter(Boolean),
  ).size;

  async function decide(id: string, ok: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(id);
    setMsg(null);
    try {
      if (ok) {
        try {
          const r = await approve({ data: { id } });
          setRows((prev) =>
            prev.map((row) => (row.id === id ? { ...row, status: "imported" } : row)),
          );
          const ownerPart =
            r.login === "created"
              ? `Owner login created: ${r.email} (password: owner mobile)`
              : r.login === "linked-existing"
                ? `Linked to owner ${r.email} (existing password kept)`
                : r.login === "exists"
                  ? "Owner already had a login"
                  : r.login === "no-email"
                    ? "No owner email given (use Create login)"
                    : (r.error ?? "Owner login failed");
          const tenantPart =
            r.tenantLogin === "created"
              ? `Tenant login created: ${r.tenantEmail} (password: tenant mobile)`
              : r.tenantLogin === "linked-existing"
                ? `Tenant linked to ${r.tenantEmail} (existing password kept)`
                : r.tenantLogin === "exists"
                  ? "Tenant login already exists"
                  : r.tenantLogin === "failed"
                    ? (r.tenantError ?? "Tenant login failed")
                    : "";
          const hasError = r.login === "failed" || r.tenantLogin === "failed";
          setMsg({
            tone: hasError ? "error" : "ok",
            text: `${r.flatExisted ? "Matched existing flat" : "Flat added"}. ${ownerPart}${tenantPart ? ` · ${tenantPart}` : ""}.`,
          });
        } catch (e) {
          setMsg({
            tone: "error",
            text:
              e instanceof Error && /15|limit|capacity|flats|duplicate|already/i.test(e.message)
                ? e.message
                : "Could not add. Please try again.",
          });
        }
        await Promise.all([load(), onApproved?.()]);
        window.dispatchEvent(new Event("registrations-changed"));
        return;
      }
      try {
        await updateDoc(doc(getFirebaseFirestore(), "flat_registrations", id), {
          status: "rejected",
          updated_at: new Date().toISOString(),
        });
        setRows((prev) =>
          prev.map((row) => (row.id === id ? { ...row, status: "rejected" } : row)),
        );
        setMsg({ tone: "ok", text: "Removed from list." });
        await Promise.all([load(), onApproved?.()]);
        window.dispatchEvent(new Event("registrations-changed"));
      } catch {
        setMsg({ tone: "error", text: "Could not update. Please try again." });
      }
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }
  const exportRows = rows.map((r) => ({
    flat_number: r.flat_number,
    owner_name: r.owner_name,
    floor: r.floor,
    mobile: r.mobile,
    owner_email: r.owner_email,
    occupancy: r.occupancy,
    members_count: r.members_count ?? null,
    tenant_name: r.tenant_name,
    tenant_phone: r.tenant_phone,
    tenant_email: r.tenant_email ?? null,
    parking_slot: r.parking_slot,
    vehicle_type: r.vehicle_type,
    vehicle_numbers: r.vehicle_numbers,
    house_tax_number: r.house_tax_number,
    aadhaar_number: r.aadhaar_number ? maskAadhaar(r.aadhaar_number) : null,
    status: r.status,
    created_at: r.created_at,
  }));

  if (mode === "approvals") {
    if (!pending.length && !proposalCount && !msg) return null;
    return (
      <Panel className="border-primary/25 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              Approval requests
            </p>
            <p className="mt-1 font-display text-xl font-semibold tracking-tight">
              Waiting for approval
            </p>
          </div>
          {proposalCount > 0 && (
            <Button asChild size="sm" variant="outline">
              <Link to={societyPath("/approvals", activeSlug) as never}>
                <Bell className="size-3.5" />
                {proposalCount} change {proposalCount === 1 ? "request" : "requests"} in Proposals
              </Link>
            </Button>
          )}
        </div>
        {msg && <div className="mt-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
        {pending.length > 0 && (
          <ul className="mt-3 divide-y divide-border">
            {pending.map((r) => {
              const isDup = existingFlatKeys.has(normalizeFlatKey(r.flat_number));
              return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold">
                      Flat {r.flat_number}{r.floor ? ` · Floor ${r.floor}` : ""} · {r.owner_name}
                    </p>
                    {isDup && (
                      <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                        Duplicate · Flat {r.flat_number} already exists
                      </span>
                    )}
                  </div>
                  <p className="text-muted-foreground">
                    {r.mobile}{r.owner_email ? ` · ${r.owner_email}` : ""} · {r.occupancy === "owner" ? "Owner lives here" : `Tenant: ${r.tenant_name}${r.tenant_email ? ` (${r.tenant_email})` : ""}`}{r.members_count ? ` · ${r.members_count} ${r.members_count === 1 ? "member" : "members"}` : ""}{r.aadhaar_number ? ` · Aadhaar ${maskAadhaar(r.aadhaar_number)}` : ""}{r.vehicle_numbers ? ` · ${r.vehicle_numbers}` : ""}
                  </p>
                </div>
                {canImport && (
                  <div className="flex gap-2">
                    {!isDup && (
                      <Button size="sm" disabled={busyId !== null} onClick={() => decide(r.id, true)}>
                        {busyId === r.id ? <Loader2 className="animate-spin" /> : <Check />}
                        {busyId === r.id ? "Adding…" : "Add flat"}
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => decide(r.id, false)}>
                      <X />{isDup ? "Reject duplicate" : "Reject"}
                    </Button>
                  </div>
                )}
              </li>
              );
            })}
          </ul>
        )}
      </Panel>
    );
  }

  return (
    <Panel className="mt-6">
      <p className="font-display text-xl font-semibold tracking-tight">Flat details form</p>
      <p className="mt-1 text-sm text-muted-foreground">Share this form in your WhatsApp group. Owners fill it from their phone.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {link && <Button asChild><a href={whatsappInvite(society?.name ?? "Apartment Society", link)} target="_blank" rel="noreferrer"><MessageCircle />Share on WhatsApp</a></Button>}
        {link && <Button variant="outline" onClick={() => { void navigator.clipboard.writeText(link); setMsg({ tone: "ok", text: "Link copied." }); }}><Copy />Copy link</Button>}
        {localPath && <Button asChild variant="outline"><a href={localPath} target="_blank" rel="noreferrer"><ExternalLink />Open form</a></Button>}
        {rows.length > 0 && <Button variant="outline" onClick={() => setExportOpen(true)}><Download />Download Excel</Button>}
      </div>
      {exportOpen && (
        <FlatExcelExportModal
          title="Download flat details (Excel)"
          sheetName="Flat details"
          fileName={`${(society?.name ?? "Apartment-Society").replace(/\s+/g, "-")}-flat-details.xlsx`}
          rows={exportRows}
          includeSubmissionMeta
          onClose={() => setExportOpen(false)}
        />
      )}
      <p className="mt-3 text-sm">
        <b>{pending.length}</b> waiting · <b>{importedRows.length}</b> added
        {uniqueImported !== importedRows.length ? ` (${uniqueImported} unique flats)` : ""}
      </p>
      {duplicateGroups.length > 0 && (
        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-sm">
          <p className="font-bold text-amber-950">
            Duplicate onboarding forms found ({duplicateGroups.length}{" "}
            {duplicateGroups.length === 1 ? "flat" : "flats"} submitted more than once)
          </p>
          <p className="mt-0.5 text-xs text-amber-900">
            This is why added forms ({importedRows.length}) are higher than unique flats ({uniqueImported}). Keep the original entry and remove the extra duplicate form below (your flat record stays safe):
          </p>
          <ul className="mt-2.5 space-y-2">
            {duplicateGroups.map((grp) => (
              <li key={grp.key} className="rounded-xl border border-amber-200 bg-white p-2.5 text-xs">
                <p className="font-bold text-[#13234a]">
                  Flat {grp.flatNumber} · submitted {grp.entries.length} times
                </p>
                <ul className="mt-1.5 divide-y divide-slate-100">
                  {grp.entries.map((entry, idx) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span className="text-slate-700">
                        <strong>{idx === 0 ? "Original" : `Duplicate #${idx}`}</strong> · {entry.owner_name} · {entry.mobile}
                        {entry.created_at ? ` · ${String(entry.created_at).slice(0, 10)}` : ""}
                      </span>
                      {idx > 0 && canImport ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId !== null}
                          onClick={() => void decide(entry.id, false)}
                          className="h-7 px-2.5 text-xs text-rose-700 hover:bg-rose-50"
                        >
                          <X className="size-3.5" />
                          {busyId === entry.id ? "Removing…" : "Remove duplicate"}
                        </Button>
                      ) : idx === 0 ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Keep
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {pending.length > 0 && <ul className="mt-3 divide-y divide-border">{pending.map((r) => {
        const isDup = existingFlatKeys.has(normalizeFlatKey(r.flat_number));
        return (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">Flat {r.flat_number}{r.floor ? ` · Floor ${r.floor}` : ""} · {r.owner_name}</p>
              {isDup && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                  Duplicate · Flat {r.flat_number} already exists
                </span>
              )}
            </div>
            <p className="text-muted-foreground">{r.mobile}{r.owner_email ? ` · ${r.owner_email}` : ""} · {r.occupancy === "owner" ? "Owner lives here" : `Tenant: ${r.tenant_name}${r.tenant_email ? ` (${r.tenant_email})` : ""}`}{r.members_count ? ` · ${r.members_count} ${r.members_count === 1 ? "member" : "members"}` : ""}{r.aadhaar_number ? ` · Aadhaar ${maskAadhaar(r.aadhaar_number)}` : ""}{r.vehicle_numbers ? ` · ${r.vehicle_numbers}` : ""}</p></div>
          {canImport && (
            <div className="flex gap-2">
              {!isDup && (
                <Button size="sm" disabled={busyId !== null} onClick={() => decide(r.id, true)}>
                  {busyId === r.id ? <Loader2 className="animate-spin" /> : <Check />}
                  {busyId === r.id ? "Adding…" : "Add flat"}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => decide(r.id, false)}>
                <X />{isDup ? "Reject duplicate" : "Reject"}
              </Button>
            </div>
          )}
        </li>);
      })}</ul>}
    </Panel>
  );
}
