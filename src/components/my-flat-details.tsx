import { useCallback, useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Notice, Panel } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { sealOnboardAadhaar } from "@/lib/crypto.functions";
import { parseMembersCount } from "@/lib/flat-registration";

type Details = { id: string; society_id: string; flat_number: string; mobile: string; floor: string | null; members_count: number | null; parking_slot: string | null; vehicle_type: string | null; vehicle_numbers: string | null; house_tax_number: string | null; aadhaar_number: string | null };
const vehicleLabel: Record<string, string> = { none: "No vehicle", "2-wheeler": "2-wheeler", "4-wheeler": "4-wheeler", both: "2 & 4-wheeler" };

export function MyFlatDetails({ userId }: { userId: string }) {
  const [flats, setFlats] = useState<Details[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(async () => {
    const db = getFirebaseFirestore();
    const snap = await getDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId)));
    const rows: Details[] = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          society_id: typeof data["society_id"] === "string" && data["society_id"].trim() ? data["society_id"].trim() : "s1",
          flat_number: String(data["flat_number"] ?? ""),
          mobile: String(data["mobile"] ?? ""),
          floor: typeof data["floor"] === "string" ? data["floor"] : null,
          members_count: parseMembersCount(data["members_count"]),
          parking_slot: typeof data["parking_slot"] === "string" ? data["parking_slot"] : null,
          vehicle_type: typeof data["vehicle_type"] === "string" ? data["vehicle_type"] : null,
          vehicle_numbers: typeof data["vehicle_numbers"] === "string" ? data["vehicle_numbers"] : null,
          house_tax_number: typeof data["house_tax_number"] === "string" ? data["house_tax_number"] : null,
          aadhaar_number: typeof data["aadhaar_number"] === "string" ? data["aadhaar_number"] : null,
        };
      })
      .sort((a, b) => a.flat_number.localeCompare(b.flat_number));
    setFlats(rows);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);
  if (!flats.length) return null;
  return <>{flats.map((f) => editing === f.id
    ? <EditForm key={f.id} flat={f} onDone={async () => { setEditing(null); await load(); }} />
    : <Panel key={f.id} className="mt-6">
      <div className="flex items-center justify-between gap-3"><p className="font-display text-xl font-semibold tracking-tight">Flat {f.flat_number} details</p><Button size="sm" variant="outline" onClick={() => setEditing(f.id)}><Pencil />Edit</Button></div>
      <dl className="mt-4 space-y-3 text-sm">{[["Mobile", f.mobile], ["Floor", f.floor], ["Family members", f.members_count ? `${f.members_count}` : null], ["Parking slot", f.parking_slot], ["Vehicle", f.vehicle_type ? vehicleLabel[f.vehicle_type] ?? f.vehicle_type : null], ["Vehicle numbers", f.vehicle_numbers], ["House tax number", f.house_tax_number], ["Aadhaar", f.aadhaar_number ? `XXXX XXXX ${f.aadhaar_number.slice(-4)}` : null]].map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words font-medium">{v || "—"}</dd></div>)}</dl>
      <p className="mt-3 text-xs text-muted-foreground">To change flat number, ask the committee.</p>
    </Panel>)}</>;
}

function EditForm({ flat, onDone }: { flat: Details; onDone: () => Promise<void> }) {
  const [v, setV] = useState({ mobile: flat.mobile ?? "", floor: flat.floor ?? "", members: flat.members_count ? String(flat.members_count) : "", parking: flat.parking_slot ?? "", type: flat.vehicle_type ?? "none", numbers: flat.vehicle_numbers ?? "", tax: flat.house_tax_number ?? "", aadhaar: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sealAadhaar = useServerFn(sealOnboardAadhaar);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  return <Panel className="mt-6"><p className="font-display text-xl font-semibold tracking-tight">Edit flat {flat.flat_number}</p>
    <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError("");
      const cleanedMobile = v.mobile.replace(/\D/g, "");
      if (cleanedMobile.length !== 10) { setBusy(false); setError("Mobile must be 10 digits."); return; }
      const parsedMembers = v.members.trim() ? parseMembersCount(v.members) : null;
      if (v.members.trim() && parsedMembers === null) { setBusy(false); setError("Family members must be between 1 and 50."); return; }
      const cleanAadhaar = v.aadhaar.replace(/\D/g, "");
      if (cleanAadhaar && cleanAadhaar.length !== 12) { setBusy(false); setError("Aadhaar must be 12 digits (or leave blank)."); return; }
      try {
        const sealed = cleanAadhaar
          ? await sealAadhaar({ data: { societyId: flat.society_id, aadhaar: cleanAadhaar } })
          : null;
        await updateDoc(doc(getFirebaseFirestore(), "flats", flat.id), {
          mobile: cleanedMobile,
          floor: v.floor.trim() || null,
          members_count: parsedMembers,
          parking_slot: v.parking.trim() || null,
          vehicle_type: v.type,
          vehicle_numbers: v.type === "none" ? null : v.numbers.trim() || null,
          house_tax_number: v.tax.trim() || null,
          ...(sealed
            ? {
                aadhaar_number: sealed.masked,
                aadhaar_last4: sealed.aadhaar_last4,
                aadhaar_encrypted: sealed.aadhaar_encrypted,
              }
            : {}),
          updated_at: new Date().toISOString(),
        });
        setBusy(false);
        await onDone();
      } catch {
        setBusy(false);
        setError("Could not save. Please try again.");
      } }}>
      <label className="text-sm">Mobile<Input inputMode="numeric" maxLength={10} required value={v.mobile} onChange={set("mobile")} /></label>
      <label className="text-sm">Floor<Input maxLength={20} value={v.floor} onChange={set("floor")} /></label>
      <label className="text-sm">Family members<Input type="number" inputMode="numeric" min={1} max={50} placeholder="e.g. 4" value={v.members} onChange={set("members")} /></label>
      <label className="text-sm">Parking slot<Input maxLength={30} value={v.parking} onChange={set("parking")} /></label>
      <label className="text-sm">Vehicle<select className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3" value={v.type} onChange={set("type")}>{Object.entries(vehicleLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {v.type !== "none" && <label className="text-sm sm:col-span-2">Vehicle numbers<Input maxLength={120} placeholder="e.g. TS09AB1234, TS07CD5678" value={v.numbers} onChange={set("numbers")} /></label>}
      <label className="text-sm sm:col-span-2">House tax number<Input maxLength={40} value={v.tax} onChange={set("tax")} /></label>
      <label className="text-sm sm:col-span-2">Aadhaar number (optional, 12 digits)<Input inputMode="numeric" maxLength={14} placeholder={flat.aadhaar_number ? `Saved: XXXX XXXX ${flat.aadhaar_number.slice(-4)} (leave blank to keep)` : "Enter 12-digit Aadhaar number"} value={v.aadhaar} onChange={set("aadhaar")} /></label>
      {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button><Button type="button" variant="outline" onClick={() => void onDone()}>Cancel</Button></div>
    </form></Panel>;
}
