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

function memberInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "MC"
  );
}

function isPrimaryOfficeBearer(designation: string): boolean {
  const lower = designation.trim().toLowerCase();
  return SENIOR_ROLES.some((r) => lower === r || lower.startsWith(`${r} `));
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
          <div className="space-y-4">
            <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#13234a] via-[#1a3166] to-[#122854] p-5 text-white shadow-md sm:p-6 print:bg-white print:text-slate-900 print:shadow-none print:ring-1 print:ring-slate-300">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-100 print:bg-slate-100 print:text-slate-800">
                      <Award className="size-3.5" />
                      {standalone && societyName ? `${societyName} · Managing Committee` : "Elected Managing Committee"}
                    </span>
                    {board.term ? (
                      <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-white print:border-slate-300 print:text-slate-800">
                        Term {board.term}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-3 font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl print:text-slate-900">
                    {board.association_name || "Managing Committee"}
                  </h2>
                  {board.registration_details ? (
                    <p className="mt-1 text-xs font-medium text-sky-100/90 sm:text-sm print:text-slate-600">
                      {board.registration_details}
                    </p>
                  ) : null}
                </div>
                <div className="flex gap-2 print:hidden">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={printCommitteeBoard}
                    className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                  >
                    <Printer className="size-4" />
                    Print
                  </Button>
                  {canEdit ? (
                    <Button
                      size="sm"
                      onClick={() => setEditing(structuredClone(board))}
                      className="bg-amber-400 font-bold text-slate-950 hover:bg-amber-300"
                    >
                      <Pencil className="size-4" />
                      Edit
                    </Button>
                  ) : null}
                </div>
              </div>

              {(board.meeting_date || board.office_address) ? (
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/15 pt-3 text-xs text-sky-100/90 print:border-slate-200 print:text-slate-600">
                  {board.meeting_date ? (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="size-3.5 shrink-0" />
                      General body meeting held on <strong className="text-white print:text-slate-900">{fmt(board.meeting_date)}</strong>
                    </span>
                  ) : null}
                  {board.office_address ? (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="size-3.5 shrink-0" />
                      {board.office_address}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </section>

            {board.members.length === 0 ? (
              <Panel>
                <p className="text-sm text-muted-foreground">No committee members listed yet.</p>
              </Panel>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm print:border-slate-300 print:shadow-none">
                <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/80 px-4 py-3 sm:px-5">
                  <h3 className="text-sm font-extrabold tracking-tight text-[#13234a] sm:text-base">
                    Committee Office Bearers &amp; Members
                  </h3>
                  <span className="rounded-full bg-[#13234a]/10 px-2.5 py-0.5 text-xs font-bold text-[#13234a]">
                    {board.members.length} {board.members.length === 1 ? "member" : "members"}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="w-14 px-4 py-3 text-center sm:px-5">#</th>
                        <th className="px-3 py-3 sm:px-5">Member Name</th>
                        <th className="px-4 py-3 sm:px-5">Designation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {board.members.map((m, i) => {
                        const primary = isPrimaryOfficeBearer(m.designation);
                        return (
                          <tr
                            key={`${m.name}-${m.designation}-${i}`}
                            className="transition-colors hover:bg-sky-50/40"
                          >
                            <td className="px-4 py-3.5 text-center font-mono text-xs font-bold text-slate-400 tabular-nums sm:px-5">
                              {String(i + 1).padStart(2, "0")}
                            </td>
                            <td className="px-3 py-3.5 sm:px-5">
                              <div className="flex items-center gap-3">
                                <div
                                  className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold sm:size-10 ${
                                    primary
                                      ? "bg-[#13234a] text-white shadow-xs print:bg-slate-200 print:text-slate-900"
                                      : "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                                  }`}
                                >
                                  {memberInitials(m.name)}
                                </div>
                                <span className="font-bold text-slate-900 sm:text-[15px]">{m.name}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 sm:px-5">
                              <span
                                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${
                                  primary
                                    ? "bg-[#13234a] text-white shadow-2xs print:bg-slate-200 print:text-slate-900"
                                    : "border border-sky-200 bg-sky-50 text-sky-800"
                                }`}
                              >
                                {m.designation}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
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
