import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Printer, Trash2, ArrowUp, ChevronsUpDown, Check } from "lucide-react";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { Field, Modal, Notice, Panel } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole, useSessionRole } from "@/lib/session";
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

export function CommitteeBoard() {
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
  if (!loaded) return null;
  if (!board && !canEdit) return null;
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
    <Panel className="mt-6 print:mt-0 print:shadow-none print:ring-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="font-display text-xl font-semibold tracking-tight">Elected Managing Committee</p>
        <div className="flex gap-2 print:hidden">
          {board && <Button variant="outline" size="sm" onClick={printCommitteeBoard}><Printer />Print</Button>}
          {canEdit && <Button size="sm" onClick={() => setEditing(board ? structuredClone(board) : blank)}>{board ? <><Pencil />Edit</> : <><Plus />Add committee</>}</Button>}
        </div>
      </div>
      {!board ? <p className="mt-3 text-sm text-muted-foreground">No committee added yet. Tap “Add committee” so all members can see it.</p> : (
        <div className="mt-4 rounded-lg border-2 border-primary/30 p-4 text-center sm:p-6">
          {board.association_name && <p className="font-display text-lg font-bold uppercase text-primary sm:text-xl">{board.association_name}</p>}
          {board.registration_details && <p className="mt-1 text-sm text-muted-foreground">{board.registration_details}</p>}
          {(board.meeting_date || board.term) && <p className="mt-4 text-sm">{board.meeting_date && <>General body meeting held on <b>{fmt(board.meeting_date)}</b>. </>}{board.term && <>Elected for <b>{board.term}</b>.</>}</p>}
          <ol className="mx-auto mt-4 max-w-lg divide-y divide-border text-left">
            {board.members.map((m, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0"><span className="mr-2 tabular-nums text-muted-foreground">{i + 1}.</span><span className="font-medium">{m.name}</span></span>
                <span className="shrink-0 text-sm font-semibold text-primary">{m.designation}</span>
              </li>
            ))}
          </ol>
          {board.office_address && <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">Registered office: {board.office_address}</p>}
        </div>
      )}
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
    </Panel>
    </div>
  );
}
