import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { addDoc, collection, getDocs, query, where } from "firebase/firestore";
import { BrandLogo } from "@/components/brand-logo";
import { Field, Notice, Panel } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useServerFn } from "@tanstack/react-start";
import { parseMembersCount, validateRegistration, type Registration } from "@/lib/flat-registration";
import { notifyFlatRegistrationSubmitted } from "@/lib/push.functions";
import { checkFlatRegistrationDuplicate } from "@/lib/residents.functions";
import { sealOnboardAadhaar } from "@/lib/crypto.functions";

export const Route = createFileRoute("/onboard/$slug")({
  head: () => ({
    meta: [
      { title: "Register your flat — SadanCloud" },
      { name: "description", content: "Share your flat details with your apartment committee." },
      { property: "og:title", content: "Register your flat — SadanCloud" },
      { property: "og:description", content: "Fill your flat, parking and vehicle details for your society portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Onboard,
});

const empty: Registration = { flat_number: "", floor: "", owner_name: "", mobile: "", owner_email: "", occupancy: "owner", tenant_name: "", tenant_phone: "", tenant_email: "", members_count: "", parking_slot: "", vehicle_type: "none", vehicle_numbers: "", house_tax_number: "", aadhaar_number: "" };
const selectClass = "mt-1.5 w-full rounded-lg bg-card px-3 py-2.5 ring-1 ring-input";

function Onboard() {
  const { slug } = Route.useParams();
  const [name, setName] = useState<string | null | undefined>(undefined);
  const [v, setV] = useState<Registration>(empty);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [societyId, setSocietyId] = useState<string | null>(null);
  const checkDuplicate = useServerFn(checkFlatRegistrationDuplicate);
  useEffect(() => {
    const db = getFirebaseFirestore();
    getDocs(query(collection(db, "societies"), where("slug", "==", slug)))
      .then((snap) => {
        const first = snap.docs[0];
        if (!first) { setSocietyId(null); setName(null); return; }
        setSocietyId(first.id);
        const n = first.data()["name"];
        setName(typeof n === "string" ? n : null);
      })
      .catch(() => { setSocietyId(null); setName(null); });
  }, [slug]);
  const set = (k: keyof Registration) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateRegistration(v);
    if (problem) { setError(problem); return; }
    if (!societyId) { setError("This apartment link is not valid."); return; }
    setBusy(true); setError("");
    try {
      const dupCheck = await checkDuplicate({ data: { societyId, flatNumber: v.flat_number.trim() } });
      if (dupCheck.duplicate) {
        setError(
          dupCheck.reason === "registered"
            ? `Flat ${v.flat_number.trim()} is already registered in ${name ?? "this society"}. Duplicate submission is not allowed.`
            : `Flat ${v.flat_number.trim()} has already been submitted and is waiting/imported. Duplicate submission is not allowed.`,
        );
        setBusy(false);
        return;
      }
      const cleanAadhaar = v.aadhaar_number.replace(/\s/g, "");
      const sealedAadhaar = await sealOnboardAadhaar({
        data: { societyId, aadhaar: cleanAadhaar },
      });
      const docRef = await addDoc(collection(getFirebaseFirestore(), "flat_registrations"), {
        ...v,
        flat_number: v.flat_number.trim(),
        floor: v.floor.trim(),
        owner_name: v.owner_name.trim(),
        mobile: v.mobile.trim(),
        owner_email: v.owner_email.trim().toLowerCase(),
        tenant_name: v.occupancy === "rented" ? v.tenant_name.trim() : "",
        tenant_phone: v.occupancy === "rented" ? v.tenant_phone.trim() : "",
        tenant_email: v.occupancy === "rented" ? v.tenant_email.trim().toLowerCase() : "",
        members_count: parseMembersCount(v.members_count),
        parking_slot: v.parking_slot.trim(),
        vehicle_numbers: v.vehicle_numbers.trim(),
        house_tax_number: v.house_tax_number.trim(),
        aadhaar_number: sealedAadhaar.masked,
        aadhaar_last4: sealedAadhaar.aadhaar_last4,
        aadhaar_encrypted: sealedAadhaar.aadhaar_encrypted,
        society_id: societyId,
        status: "pending",
        created_at: new Date().toISOString(),
      });
      void notifyFlatRegistrationSubmitted({ data: { registrationId: docRef.id } }).catch(() => {});
      setDone(true);
    } catch {
      setError("Could not send. Please check your details and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8">
      <div className="flex justify-center">
        <div className="logo-3d-sparkle">
          <BrandLogo sparkle className="h-24 w-auto" />
        </div>
      </div>
      {name === undefined ? <p className="text-muted-foreground">Loading…</p> : name === null ? <Notice tone="error">This apartment link is not valid. Please ask your committee for the correct link.</Notice> : done ? (
        <Panel className="text-center"><CheckCircle2 className="mx-auto size-12 text-sage-deep" /><h1 className="mt-3 font-display text-2xl font-semibold">Thank you!</h1><p className="mt-2 text-muted-foreground">Your details were sent to the {name} committee.</p><Button className="mt-5" variant="outline" onClick={() => { setV(empty); setDone(false); }}>Add another flat</Button></Panel>
      ) : (
        <Panel>
          <div className="mb-3 flex justify-center">
            <span className="inline-block rounded-full bg-sidebar-accent px-3 py-1 text-center text-xs font-semibold text-sidebar-accent-foreground">
              {name} · /{slug}
            </span>
          </div>
          <h1 className="text-center font-display text-2xl font-semibold">Register your flat</h1>
          <p className="mt-1 text-center text-sm text-muted-foreground">Only your committee can see these details.</p>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-3"><Field label="Flat number *" required value={v.flat_number} onChange={set("flat_number")} maxLength={20} /><Field label="Floor" value={v.floor} onChange={set("floor")} maxLength={20} /></div>
            <Field label="Owner name *" required value={v.owner_name} onChange={set("owner_name")} maxLength={100} />
            <Field label="Owner mobile *" required inputMode="numeric" value={v.mobile} onChange={set("mobile")} maxLength={10} hint="Your mobile number will be your first password." />
            <Field label="Owner email *" type="email" required value={v.owner_email} onChange={set("owner_email")} maxLength={200} hint="Required — you will log in with this email." />
            <label className="block"><span className="text-sm font-medium text-muted-foreground">Who lives in the flat?</span>
              <select className={selectClass} value={v.occupancy} onChange={set("occupancy")}><option value="owner">Owner lives here</option><option value="rented">Rented to tenant</option></select></label>
            {v.occupancy === "rented" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Tenant name *" required value={v.tenant_name} onChange={set("tenant_name")} maxLength={100} />
                  <Field
                    label="Tenant mobile *"
                    required
                    inputMode="numeric"
                    value={v.tenant_phone}
                    onChange={set("tenant_phone")}
                    maxLength={10}
                    hint="Tenant's mobile number will be their first password."
                  />
                </div>
                <Field
                  label="Tenant email *"
                  type="email"
                  required
                  value={v.tenant_email}
                  onChange={set("tenant_email")}
                  maxLength={200}
                  hint="Required — tenant will log in with this email (isolated to this flat)."
                />
              </div>
            )}
            <Field
              label="Family members living in flat *"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              required
              placeholder="e.g. 4"
              value={v.members_count}
              onChange={set("members_count")}
              hint={
                v.occupancy === "rented"
                  ? "Total tenant / household members living in this flat."
                  : "Total family members living in this flat."
              }
            />
            <div className="grid grid-cols-2 gap-3"><Field label="Parking slot" value={v.parking_slot} onChange={set("parking_slot")} maxLength={30} />
              <label className="block"><span className="text-sm font-medium text-muted-foreground">Vehicle</span>
                <select className={selectClass} value={v.vehicle_type} onChange={set("vehicle_type")}><option value="none">None</option><option value="2-wheeler">2-wheeler</option><option value="4-wheeler">4-wheeler</option><option value="both">Both</option></select></label></div>
            {v.vehicle_type !== "none" && <Field label="Vehicle numbers" placeholder="e.g. AP 31 AB 1234" value={v.vehicle_numbers} onChange={set("vehicle_numbers")} maxLength={120} />}
            <Field label="House tax assessment number (optional)" value={v.house_tax_number} onChange={set("house_tax_number")} maxLength={40} />
            <Field label="Aadhaar number *" required inputMode="numeric" value={v.aadhaar_number} onChange={set("aadhaar_number")} maxLength={14} hint="12 digits. Kept private and shown only as XXXX XXXX 1234." />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Sending…" : "Send details"}</Button>
          </form>
        </Panel>
      )}
    </main>
  );
}
