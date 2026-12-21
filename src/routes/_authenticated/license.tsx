import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice, PageHero, Panel } from "@/components/app-ui";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { useSessionRole } from "@/lib/session";
import { daysLeft, extendBy } from "@/lib/license";

export const Route = createFileRoute("/_authenticated/license")({
  head: () => ({ meta: [{ title: "Website Renewal — SadanCloud" }, { name: "description", content: "Admin controls for the yearly website subscription and renewals." }, { property: "og:title", content: "Website Renewal — SadanCloud" }, { property: "og:description", content: "Renew the society website subscription." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: LicensePage,
});

type Renewal = { id: string; old_expires_on: string; new_expires_on: string; note: string | null; renewed_at: string };

function LicensePage() {
  const { role, societyName } = useSessionRole();
  const [expires, setExpires] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<Renewal[]>([]);
  const [custom, setCustom] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  async function load() {
    try {
      const db = getFirebaseFirestore();
      const [licSnap, histSnap] = await Promise.all([
        getDoc(doc(db, "society_license", "current")),
        getDocs(collection(db, "license_renewals")),
      ]);
      const exp = licSnap.exists() ? licSnap.data()["expires_on"] : null;
      setExpires(typeof exp === "string" && exp ? exp : extendBy(new Date().toISOString().slice(0, 10), 12));
      const rows: Renewal[] = histSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            old_expires_on: String(data["old_expires_on"] ?? ""),
            new_expires_on: String(data["new_expires_on"] ?? ""),
            note: typeof data["note"] === "string" ? data["note"] : null,
            renewed_at: String(data["renewed_at"] ?? ""),
          };
        })
        .sort((a, b) => b.renewed_at.localeCompare(a.renewed_at));
      setHistory(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load license details.");
    } finally {
      setLoaded(true);
    }
  }
  useEffect(() => { void load(); }, []);
  if (role && role !== "admin") return <main className="p-8"><h1 className="text-2xl font-bold">Only the Admin can open this page.</h1></main>;
  if (!loaded || !expires) return <main className="p-8 text-muted-foreground">Loading…</main>;
  const left = daysLeft(expires);
  const status =
    left < 0
      ? { label: "Expired", tone: "bg-rose-50 text-rose-700" }
      : left <= 30
        ? { label: "Ending soon", tone: "bg-amber-50 text-amber-700" }
        : { label: "Active", tone: "bg-emerald-50 text-emerald-700" };
  async function renew(date: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      const db = getFirebaseFirestore();
      const now = new Date().toISOString();
      await Promise.all([
        setDoc(doc(db, "society_license", "current"), { expires_on: date, updated_at: now }, { merge: true }),
        addDoc(collection(db, "license_renewals"), {
          old_expires_on: expires,
          new_expires_on: date,
          note: note.trim() || null,
          renewed_at: now,
        }),
      ]);
      setMessage(`Renewed. New end date: ${date}.`);
      setNote("");
      setCustom("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not renew license.");
    } finally {
      setBusy(false);
    }
  }
  async function removeEntry(id?: string) {
    if (!window.confirm(id ? "Delete this renewal entry? The end date stays the same." : "Clear all renewal history? The end date stays the same.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const db = getFirebaseFirestore();
      if (id) {
        await deleteDoc(doc(db, "license_renewals", id));
      } else {
        const snap = await getDocs(collection(db, "license_renewals"));
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      setMessage(id ? "Entry deleted." : "History cleared.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update history.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-4xl space-y-5 px-3 py-4 sm:px-4 md:px-10 md:py-8">
      <PageHero
        eyebrow={societyName ?? "PLATFORM SUBSCRIPTION"}
        title="Website Renewal"
        subtitle="Manage yearly subscription end dates and review past renewal records."
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#13234a]">
            <BadgeCheck className="size-5 text-sky-600" />
            Subscription Status
          </h2>
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${status.tone}`}>{status.label}</span>
        </div>
        <p className="mt-2 text-sm font-medium text-slate-700">Ends on <b>{expires}</b> · {left < 0 ? `${-left} days ago` : `${left} days left`}</p>
        <p className="mt-1 text-xs text-slate-500">After this date everyone except you sees a "subscription expired" screen. No data is deleted.</p>
      </Panel>
      <Panel className="space-y-4">
        <div><Label htmlFor="note">Note (optional, e.g. fee received)</Label><Input id="note" className="mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-xl bg-[#13234a] text-white hover:bg-[#193168]" disabled={busy} onClick={() => renew(extendBy(expires, 12))}>Renew 1 year</Button>
          <Button variant="outline" className="rounded-xl" disabled={busy} onClick={() => renew(extendBy(expires, 3))}>Add 3 months</Button>
          <Button variant="outline" className="rounded-xl" disabled={busy} onClick={() => renew(extendBy(expires, 1))}>Add 1 month</Button>
        </div>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (custom) void renew(custom); }}>
          <div><Label htmlFor="custom">Or choose an end date</Label><Input id="custom" type="date" className="mt-1.5" value={custom} onChange={(e) => setCustom(e.target.value)} /></div>
          <Button variant="outline" className="rounded-xl" type="submit" disabled={busy || !custom}>Set date</Button>
        </form>
        {error && <Notice tone="error">{error}</Notice>}{message && <Notice tone="ok">{message}</Notice>}
      </Panel>
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-[#13234a]">Renewal history</h2>
          {history.length > 0 && <Button variant="outline" size="sm" className="rounded-xl" disabled={busy} onClick={() => removeEntry()}>Clear all history</Button>}
        </div>
        <p className="mt-1 text-xs text-slate-500">To change the end date, pick a new date above and tap Set date.</p>
        {!history.length && <p className="mt-3 text-sm text-slate-500">No renewals yet.</p>}
        <div className="mt-3 space-y-2">
          {history.map((h) => (
            <div key={h.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-sm">
              <p className="text-slate-700">{h.renewed_at.slice(0, 10)} · {h.old_expires_on} → <b className="text-[#13234a]">{h.new_expires_on}</b>{h.note ? ` · ${h.note}` : ""}</p>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => removeEntry(h.id)}>Delete</Button>
            </div>
          ))}
        </div>
      </Panel>
    </main>
  );
}
