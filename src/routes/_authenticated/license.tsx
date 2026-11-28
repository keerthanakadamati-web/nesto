import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/app-ui";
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
  const status = left < 0 ? { label: "Expired", tone: "text-destructive" } : left <= 30 ? { label: "Ending soon", tone: "text-destructive" } : { label: "Active", tone: "text-primary" };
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
  return <main className="min-h-screen px-4 py-8 md:px-10"><div className="mx-auto max-w-3xl">
    <p className="text-sm font-semibold uppercase text-muted-foreground">{societyName ?? "SadanCloud"}</p>
    <h1 className="mt-1 flex items-center gap-3 text-3xl font-bold"><BadgeCheck className="size-7 text-primary" />Website Renewal</h1>
    <section className="mt-6 rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="text-lg font-semibold">Status: <span className={status.tone}>{status.label}</span></h2>
      <p className="mt-1 text-sm text-muted-foreground">Ends on {expires} · {left < 0 ? `${-left} days ago` : `${left} days left`}</p>
      <p className="mt-2 text-sm">After this date everyone except you sees a "subscription expired" screen. No data is deleted.</p>
    </section>
    <section className="mt-6 space-y-4">
      <div><Label htmlFor="note">Note (optional, e.g. fee received)</Label><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => renew(extendBy(expires, 12))}>Renew 1 year</Button>
        <Button variant="outline" disabled={busy} onClick={() => renew(extendBy(expires, 3))}>Add 3 months</Button>
        <Button variant="outline" disabled={busy} onClick={() => renew(extendBy(expires, 1))}>Add 1 month</Button>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (custom) void renew(custom); }}>
        <div><Label htmlFor="custom">Or choose an end date</Label><Input id="custom" type="date" value={custom} onChange={(e) => setCustom(e.target.value)} /></div>
        <Button variant="outline" type="submit" disabled={busy || !custom}>Set date</Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}{message && <Notice tone="ok">{message}</Notice>}
    </section>
    <section className="mt-8"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">Renewal history</h2>{history.length > 0 && <Button variant="outline" size="sm" disabled={busy} onClick={() => removeEntry()}>Clear all history</Button>}</div>
      <p className="mt-1 text-sm text-muted-foreground">To change the end date, pick a new date above and tap Set date.</p>
      {!history.length && <p className="mt-3 text-sm text-muted-foreground">No renewals yet.</p>}
      {history.map((h) => <div key={h.id} className="mt-3 flex items-center justify-between gap-2 border-b border-border pb-3 text-sm"><p>{h.renewed_at.slice(0, 10)} · {h.old_expires_on} → <b>{h.new_expires_on}</b>{h.note ? ` · ${h.note}` : ""}</p><Button variant="ghost" size="sm" disabled={busy} onClick={() => removeEntry(h.id)}>Delete</Button></div>)}
    </section>
  </div></main>;
}
