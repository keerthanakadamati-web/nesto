import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Trash2, ArrowUp, ChevronsUpDown, Check, Award, MapPin, CalendarDays } from "lucide-react";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { Field, Modal, Notice, Panel } from "@/components/app-ui";
import { PageLoader } from "@/components/page-loader";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { usePortalMode } from "@/lib/portal-mode";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";

type Member = { name: string; designation: string; flat_id?: string };
type Owner = { id: string; flat_number: string; resident_name: string };
type Board = { association_name: string; registration_details: string; office_address: string; meeting_date: string | null; term: string; members: Member[] };
const DESIGNATIONS = ["President", "Vice President", "Secretary", "Joint Secretary", "Treasurer", "Joint Treasurer", "Adviser", "Legal Adviser", "Executive Member"];
const fmt = (d: string | null) => (d ? d.split("-").reverse().join(".") : "");

function OwnerPicker({ member, owners, loading, onChange }: { member: Member; owners: Owner[]; loading: boolean; onChange: (member: Member) => void }) {
  const [open, setOpen] = useState(false);
  const selected = owners.find((owner) => owner.id === member.flat_id);
  return <div className="min-w-0 space-y-2">
    <span className="text-sm font-medium">Select owner</span>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-label="Select owner" aria-expanded={open} disabled={loading} className="h-auto min-h-10 w-full justify-between whitespace-normal text-left">
          <span className="min-w-0 break-words">{loading ? "Loading owners…" : selected ? `Flat ${selected.flat_number} – ${selected.resident_name}` : member.name || "Select owner"}</span><ChevronsUpDown className="shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="z-60 w-[var(--radix-popover-trigger-width)] p-0">
        <Command filter={(value, search) => value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) ? 1 : 0}>
          <CommandInput placeholder="Search owner or flat number…" />
          <CommandList>
            <CommandEmpty>No owners found.</CommandEmpty>
            <CommandGroup>{owners.map((owner) => <CommandItem key={owner.id} value={`${owner.flat_number} ${owner.resident_name}`} onSelect={() => { onChange({ ...member, name: owner.resident_name, flat_id: owner.id }); setOpen(false); }}>
              <span className="min-w-0 break-words">Flat {owner.flat_number} – {owner.resident_name}</span>{selected?.id === owner.id && <Check className="ml-auto shrink-0" />}
            </CommandItem>)}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
    <Field label="Name" value={member.name} onChange={(e) => onChange({ ...member, name: e.target.value })} />
  </div>;
}

const SENIOR_ROLES = ["president", "secretary", "treasurer"];

function isPrimaryOfficeBearer(designation: string): boolean {
  const lower = designation.trim().toLowerCase();
  return SENIOR_ROLES.some((r) => lower === r || lower.startsWith(`${r} `));
}

function postToneClass(designation: string): string {
  const lower = designation.trim().toLowerCase();
  if (lower === "president" || lower.startsWith("president ")) return "font-bold text-[#13234a]";
  if (
    lower === "secretary" ||
    lower.startsWith("secretary ") ||
    lower === "treasurer" ||
    lower.startsWith("treasurer ")
  ) {
    return "font-bold text-sky-700";
  }
  return "font-medium text-slate-600";
}

export function CommitteeBoard({
  standalone = false,
  societyName,
}: { standalone?: boolean; societyName?: string | null } = {}) {
  const { role } = useSessionRole();
  const canEdit = role === "president" || role === "admin";
  const [board, setBoard] = useState<Board | null>(null);
  const [societyId, setSocietyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Board | null>(null);
  const [msg, setMsg] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [ownersLoading, setOwnersLoading] = useState(false);
  const [ownersError, setOwnersError] = useState("");

  useEffect(() => {
    if (!editing || !societyId || !canEdit) return;
    let cancelled = false;
    setOwners([]);
    setOwnersLoading(true);
    setOwnersError("");
    void (async () => {
      try {
        const db = getFirebaseFirestore();
        const snap = await getDocs(query(collection(db, "flats"), where("society_id", "==", societyId)));
        if (cancelled) return;
        const rows: Owner[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            flat_number: String(data["flat_number"] ?? ""),
            resident_name: String(data["resident_name"] ?? ""),
          };
        });
        setOwners(rows.sort((a, b) => a.flat_number.localeCompare(b.flat_number, undefined, { numeric: true })));
      } catch {
        if (!cancelled) setOwnersError("Could not load owners. Close and reopen Committee details to try again.");
      } finally {
        if (!cancelled) setOwnersLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [societyId, canEdit, Boolean(editing)]);

  const load = useCallback(async () => {
    const user = await getFirebaseUser();
    const { societyId: sid } = user ? await fetchUserRole(user.uid) : { societyId: null };
    const id = sid ?? "s1";
    setSocietyId(id);
    try {
      const db = getFirebaseFirestore();
      const snap = await getDoc(doc(db, "society_board", id));
      if (snap.exists()) {
        const data = snap.data();
        setBoard({
          association_name: String(data["association_name"] ?? ""),
          registration_details: String(data["registration_details"] ?? ""),
          office_address: String(data["office_address"] ?? ""),
          meeting_date: typeof data["meeting_date"] === "string" ? data["meeting_date"] : null,
          term: String(data["term"] ?? ""),
          members: Array.isArray(data["members"]) ? (data["members"] as Member[]) : [],
        });
      } else {
        setBoard(null);
      }
    } catch {
      setBoard(null);
    }
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!editing || !societyId) return;
    const members = editing.members.map((m) => ({ name: m.name.trim(), designation: m.designation.trim(), ...(m.flat_id ? { flat_id: m.flat_id } : {}) })).filter((m) => m.name);
    const row = { society_id: societyId, ...editing, members, updated_at: new Date().toISOString() };
    try {
      await setDoc(doc(getFirebaseFirestore(), "society_board", societyId), row, { merge: true });
      setEditing(null); setMsg(""); await load();
    } catch {
      setMsg("Could not save. Please try again.");
    }
  }
  if (!loaded) return standalone ? <PageLoader title="Loading managing committee…" /> : null;
  if (!board && !canEdit) {
    return standalone ? (
      <Panel>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          {societyName ?? "Society Governance"}
        </p>
        <p className="mt-1 font-display text-xl font-semibold tracking-tight">Managing Committee</p>
        <p className="mt-3 text-sm text-muted-foreground">
          Managing committee details have not been published by the President yet.
        </p>
      </Panel>
    ) : null;
  }
  const blank: Board = { association_name: "", registration_details: "", office_address: "", meeting_date: null, term: "", members: [] };

  function printCommitteeBoard() {
    document.body.classList.add("print-committee-only");
    const cleanup = () => document.body.classList.remove("print-committee-only");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    setTimeout(cleanup, 1500);
  }

  return (
    <div data-print-committee>
      <div className={standalone ? "" : "mt-6 print:mt-0"}>
        {!board ? (
          <Panel className="print:shadow-none print:ring-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                  Society Governance
                </p>
                <p className="mt-1 font-display text-xl font-semibold tracking-tight">
                  Elected Managing Committee
                </p>
              </div>
              {canEdit ? (
                <Button size="sm" onClick={() => setEditing(blank)}>
                  <Plus />
                  Add committee
                </Button>
              ) : null}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {canEdit
                ? "No committee added yet. Tap “Add committee” so all residents can view the managing committee."
                : "Managing committee details have not been published by the President yet."}
            </p>
          </Panel>
        ) : (
          <section className="overflow-hidden rounded-2xl border border-slate-300 bg-white text-slate-900 shadow-sm print:border-slate-400 print:shadow-none">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#13234a] via-amber-400 to-[#13234a]" />
            <div className="relative border-b border-slate-200 px-4 py-5 sm:px-6">
              <div className="flex flex-wrap items-center justify-end gap-2 pb-3 sm:absolute sm:right-5 sm:top-4 sm:pb-0 print:hidden">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={printCommitteeBoard}
                  className="h-8 gap-1.5 rounded-lg border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="size-3.5" />
                  Print
                </Button>
                {canEdit ? (
                  <Button
                    size="sm"
                    onClick={() => setEditing(structuredClone(board))}
                    className="h-8 gap-1.5 rounded-lg bg-[#13234a] text-xs font-bold text-white hover:bg-[#193168]"
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                ) : null}
              </div>

              <div className="text-center sm:px-28">
                <p className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-amber-700">
                  <Award className="size-3.5" />
                  {standalone && societyName
                    ? `${societyName} · Managing Committee Directory`
                    : "Managing Committee Directory"}
                </p>
                <h2 className="mt-1 font-display text-lg font-extrabold tracking-tight text-[#13234a] sm:text-2xl">
                  {board.association_name || "Managing Committee"}
                  {board.term ? ` · Term ${board.term}` : ""}
                </h2>
                {(board.registration_details || board.meeting_date || board.office_address) ? (
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {board.registration_details ? (
                      <span className="font-medium text-slate-600">{board.registration_details}</span>
                    ) : null}
                    {board.meeting_date ? (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3.5 text-slate-400" />
                        GBM {fmt(board.meeting_date)}
                      </span>
                    ) : null}
                    {board.office_address ? (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3.5 text-slate-400" />
                        {board.office_address}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {board.members.length === 0 ? (
              <p className="px-6 py-8 text-center text-sm text-muted-foreground">
                No committee members listed yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-amber-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="w-14 px-4 py-3 text-center sm:px-6">No.</th>
                      <th className="px-3 py-3 sm:px-6">Name</th>
                      <th className="px-4 py-3 text-right sm:px-6">Post Held</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {board.members.map((m, i) => {
                      const primary = isPrimaryOfficeBearer(m.designation);
                      return (
                        <tr
                          key={`${m.name}-${m.designation}-${i}`}
                          className={i % 2 === 1 ? "bg-slate-50/60" : "bg-white"}
                        >
                          <td className="px-4 py-3.5 text-center font-mono text-xs font-semibold text-slate-500 tabular-nums sm:px-6">
                            {i + 1}
                          </td>
                          <td
                            className={`px-3 py-3.5 sm:px-6 sm:text-[15px] ${
                              primary ? "font-bold text-[#13234a]" : "font-medium text-slate-800"
                            }`}
                          >
                            {m.name}
                          </td>
                          <td className={`px-4 py-3.5 text-right whitespace-nowrap sm:px-6 ${postToneClass(m.designation)}`}>
                            {m.designation}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
      {editing && (
        <Modal title="Committee details" onClose={() => setEditing(null)}>
          <div className="space-y-4">
            <Field label="Association name" placeholder="e.g. Flat Owners Welfare Association" value={editing.association_name} onChange={(e) => setEditing({ ...editing, association_name: e.target.value })} />
            <Field label="Registration details (optional)" placeholder="e.g. Society No.170 of 2010" value={editing.registration_details} onChange={(e) => setEditing({ ...editing, registration_details: e.target.value })} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="General body meeting date" type="date" value={editing.meeting_date ?? ""} onChange={(e) => setEditing({ ...editing, meeting_date: e.target.value || null })} />
              <Field label="Elected for (term)" placeholder="e.g. 2026 – 2027" value={editing.term} onChange={(e) => setEditing({ ...editing, term: e.target.value })} />
            </div>
            <Field label="Registered office address (optional)" value={editing.office_address} onChange={(e) => setEditing({ ...editing, office_address: e.target.value })} />
            <p className="text-sm font-semibold">Members</p>
            {ownersError && <Notice tone="error">{ownersError}</Notice>}
            <datalist id="designations">{DESIGNATIONS.map((d) => <option key={d} value={d} />)}</datalist>
            {editing.members.map((m, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 border-b border-border pb-4 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <span className="pb-3 text-sm text-muted-foreground">{i + 1}.</span>
                <div className="col-span-2 min-w-0 sm:col-span-1"><OwnerPicker member={m} owners={owners} loading={ownersLoading} onChange={(member) => setEditing({ ...editing, members: editing.members.map((x, j) => j === i ? member : x) })} /></div>
                <div className="min-w-0"><Field label="Post" list="designations" value={m.designation} onChange={(e) => setEditing({ ...editing, members: editing.members.map((x, j) => (j === i ? { ...x, designation: e.target.value } : x)) })} /></div>
                <div className="flex gap-2">
                <Button variant="outline" size="icon" aria-label="Move up" disabled={i === 0} onClick={() => { const a = [...editing.members]; const current = a[i]; const previous = a[i - 1]; if (!current || !previous) return; a[i - 1] = current; a[i] = previous; setEditing({ ...editing, members: a }); }}><ArrowUp /></Button>
                <Button variant="outline" size="icon" aria-label="Remove member" onClick={() => setEditing({ ...editing, members: editing.members.filter((_, j) => j !== i) })}><Trash2 /></Button>
                </div>
              </div>
            ))}
            <Button variant="outline" onClick={() => setEditing({ ...editing, members: [...editing.members, { name: "", designation: "Executive Member" }] })}><Plus />Add member</Button>
            {msg && <Notice tone="error">{msg}</Notice>}
            <Button className="w-full" onClick={save}>Save</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Standalone page displaying the society's Managing Committee role cards (Design 1). */
export function CommitteePage() {
  const { role, loading, societyName } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const navigate = useNavigate();
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";

  useEffect(() => {
    if (loading || (role === "resident" && portal.loading)) return;
    if (isTenantView) {
      void navigate({ to: societyPath("/my-maintenance", activeSlug) as never, replace: true });
    }
  }, [loading, portal.loading, role, isTenantView, activeSlug, navigate]);

  if (loading || (role === "resident" && portal.loading) || isTenantView) {
    return <PageLoader title="Loading managing committee…" />;
  }

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <CommitteeBoard standalone societyName={societyName} />
      </div>
    </main>
  );
}
