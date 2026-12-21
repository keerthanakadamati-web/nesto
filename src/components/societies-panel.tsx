import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent } from "react";
import { Building2, Lock, Plus, RotateCcw, Trash2 } from "lucide-react";
import { EmailAuthProvider, reauthenticateWithCredential } from "firebase/auth";
import { collection, deleteDoc, doc, getDocs, getDocsFromServer, query, setDoc, updateDoc, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, PageHero } from "@/components/app-ui";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { clearSessionCache, useSessionRole } from "@/lib/session";
import { nextSocietyCode } from "@/lib/society-code";
import { provisionSociety } from "@/lib/society-provisioning.functions";
import { FlatExcelImport } from "@/components/flat-excel-import";
import { CommitteeManager } from "@/components/society-committee";
import { loadDeletedRecords, restoreDeletedRecord, type DeletedRecord } from "@/lib/recycle-bin";
import { syncLegacyS1Collections, type LegacyS1CollectionStat } from "@/lib/society-db";
import { createResidentLogin, manageTenantLogin } from "@/lib/residents.functions";
import { S0_DEMO_OWNER_PIN, S0_DEMO_PASSWORD, seedS0DemoSociety } from "@/lib/seed-s0-demo";

type Society = { id: string; code: string; slug: string; name: string; city: string | null; total_flats: number; president_name: string | null; president_email: string | null; status: string; created_at: string };


export function SocietiesPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { role, userId } = useSessionRole();
  const [rows, setRows] = useState<Society[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Society | "new" | null>(null);
  const [recycleFor, setRecycleFor] = useState<Society | null>(null);
  const [resetFor, setResetFor] = useState<Society | null>(null);
  const [origin, setOrigin] = useState("https://sadan.cloud");
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  const navigate = useNavigate();
  async function openSociety(id: string) {
    if (!userId) return;
    try {
      const db = getFirebaseFirestore();
      await setDoc(doc(db, "user_roles", userId), { society_id: id }, { merge: true });
      clearSessionCache();
      void navigate;
      const slug = rows?.find((s) => s.id === id)?.slug;
      window.location.href = slug ? `/${slug}/dashboard` : "/dashboard?apartment=1";
    } catch {
      alert("Could not switch apartment. Please try again.");
    }
  }
  const [error, setError] = useState("");
  const [seedNotice, setSeedNotice] = useState("");
  const [seedProgress, setSeedProgress] = useState("");
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [importing, setImporting] = useState<Society | null>(null);
  const [committee, setCommittee] = useState<Society | null>(null);
  const [s1Syncing, setS1Syncing] = useState(false);
  const [s1Stats, setS1Stats] = useState<LegacyS1CollectionStat[] | null>(null);
  const [s1SyncErr, setS1SyncErr] = useState("");
  const runCreateLogin = useServerFn(createResidentLogin);
  const runManageTenant = useServerFn(manageTenantLogin);

  async function runS1Sync() {
    setS1Syncing(true);
    setS1SyncErr("");
    try {
      const stats = await syncLegacyS1Collections();
      setS1Stats(stats);
    } catch (err) {
      setS1SyncErr(err instanceof Error ? err.message : "Could not check s1 legacy data.");
    } finally {
      setS1Syncing(false);
    }
  }

  async function runSeedS0() {
    if (!userId) return;
    setCreatingDemo(true);
    setError("");
    setSeedNotice("");
    setSeedProgress("Starting S0 demo setup…");
    try {
      const res = await seedS0DemoSociety(userId, runCreateLogin, setSeedProgress, runManageTenant);
      await load();
      setSeedNotice(
        `S0 Demo ready! ${res.flatsReady} flats (${res.loginsReady} logins) · Password: ${S0_DEMO_PASSWORD} · Flat 101 (President), 102 (Secretary), 103 (Treasurer), Vikram Rao (flat105) owns 105 & 202 with isolated tenant logins tenant105 & tenant202, Flat 204 uses Tenant Mode PIN (${S0_DEMO_OWNER_PIN}).${res.errors.length ? ` Warnings: ${res.errors.join("; ")}` : ""}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not seed S0 Demo society.");
    } finally {
      setCreatingDemo(false);
      setSeedProgress("");
    }
  }
  async function load() {
    try {
      const db = getFirebaseFirestore();
      const [socSnap, flatSnap] = await Promise.all([
        getDocs(collection(db, "societies")),
        getDocs(collection(db, "flats")).catch(() => null),
      ]);
      const societies: Society[] = socSnap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            code: String(data["code"] ?? ""),
            slug: String(data["slug"] ?? ""),
            name: String(data["name"] ?? ""),
            city: typeof data["city"] === "string" ? data["city"] : null,
            total_flats: Number(data["total_flats"] ?? 0),
            president_name: typeof data["president_name"] === "string" ? data["president_name"] : null,
            president_email: typeof data["president_email"] === "string" ? data["president_email"] : null,
            status: String(data["status"] ?? "active"),
            created_at: String(data["created_at"] ?? ""),
          };
        })
        .sort((a, b) => {
          if (a.id === "s0") return -1;
          if (b.id === "s0") return 1;
          return a.created_at.localeCompare(b.created_at);
        });
      const flatCounts: Record<string, number> = {};
      flatSnap?.docs.forEach((d) => {
        const sid = d.data()["society_id"];
        if (typeof sid === "string") flatCounts[sid] = (flatCounts[sid] ?? 0) + 1;
      });
      setRows(societies);
      setCounts(flatCounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load societies.");
      setRows([]);
    }
  }
  useEffect(() => { void load(); }, []);
  if (role && role !== "admin") return <main className="p-8"><h1 className="text-2xl font-bold">Only the Admin can open this page.</h1></main>;
  const actionButtons = (
    <div className="flex flex-wrap gap-2">
      {rows && !rows.some((s) => s.id === "s0") && (
        <Button
          variant="outline"
          className={
            embedded
              ? "rounded-xl border-slate-300"
              : "rounded-xl border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
          }
          disabled={creatingDemo}
          onClick={() => void runSeedS0()}
        >
          <Plus className="h-4 w-4" />
          {creatingDemo ? "Seeding S0…" : "Create & Seed S0 Demo"}
        </Button>
      )}
      <Button
        className={
          embedded
            ? "rounded-xl bg-[#13234a] text-white hover:bg-[#193168]"
            : "rounded-xl bg-amber-400 font-bold text-slate-950 hover:bg-amber-300"
        }
        onClick={() => setEditing("new")}
      >
        <Plus className="h-4 w-4" />
        Add society
      </Button>
    </div>
  );
  return <section className={embedded ? "mt-2 space-y-5" : "mx-auto max-w-6xl space-y-5 px-3 py-4 sm:px-4 md:px-10 md:py-8"}>
    {embedded ? (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#13234a] sm:text-xl">
            <span className="flex size-8 items-center justify-center rounded-xl bg-sky-50 text-[#13234a]">
              <Building2 className="h-4 w-4" />
            </span>
            Societies
          </h2>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">All apartments using SadanCloud. Each one gets its own code (s1, s2…).</p>
        </div>
        {actionButtons}
      </div>
    ) : (
      <PageHero
        eyebrow="PLATFORM ADMIN"
        title="Societies"
        subtitle="All apartments using SadanCloud. Each one gets its own code (s1, s2…)."
        actions={actionButtons}
      />
    )}
    {seedProgress && <div className="mt-4"><Notice tone="ok">{seedProgress}</Notice></div>}
    {seedNotice && <div className="mt-4"><Notice tone="ok">{seedNotice}</Notice></div>}
    {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
    {!rows ? <p className="mt-6 text-sm text-slate-500">Loading…</p> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((s) => <article key={s.id} className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-2"><span className="rounded-lg bg-[#13234a] px-2.5 py-1 text-xs font-extrabold uppercase text-white">{s.code}</span><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{s.status === "active" ? "Active" : "Paused"}</span></div>
        <h2 className="mt-3 text-lg font-bold text-slate-900">{s.name}</h2>
        <p className="text-xs text-slate-500">{s.city || "City not set"}</p>
        <a href={`${origin}/${s.slug}`} target="_blank" rel="noreferrer" className="mt-2 inline-block break-all text-xs font-semibold text-sky-700 underline underline-offset-2 hover:opacity-80">{origin}/<span className="font-bold">{s.slug}</span></a>
        <p className="mt-2 text-sm text-slate-700">Flats added: <b>{counts[s.id] ?? 0}</b> of {s.total_flats}</p>
        <p className="text-xs text-slate-500">President: {s.president_name || "—"}{s.president_email ? ` · ${s.president_email}` : ""}</p>
        <div className="mt-4 grid grid-cols-2 gap-2"><Button variant="outline" className="rounded-xl" onClick={() => setEditing(s)}>Edit</Button><Button variant="outline" className="rounded-xl" onClick={() => setImporting(s)}>Upload Excel</Button><Button className="col-span-2 rounded-xl" variant="secondary" onClick={() => setCommittee(s)}>Manage Committee</Button><Button variant="outline" className="rounded-xl" onClick={() => setRecycleFor(s)}><Trash2 className="h-4 w-4" />Recycle Bin</Button><Button variant="outline" className="rounded-xl" onClick={() => setResetFor(s)}><RotateCcw className="h-4 w-4" />Reset Test Data</Button>{s.id === "s0" && <Button className="col-span-2 rounded-xl" variant="secondary" disabled={creatingDemo} onClick={() => void runSeedS0()}>{creatingDemo ? "Seeding S0 Demo…" : "Seed S0 Demo Data (10 Flats)"}</Button>}{s.id === "s1" && <Button className="col-span-2 rounded-xl" variant="secondary" disabled={s1Syncing} onClick={() => void runS1Sync()}>{s1Syncing ? "Checking & Syncing S1…" : "Check & Sync Legacy S1 Data"}</Button>}<Button className="col-span-2 rounded-xl bg-[#13234a] text-white hover:bg-[#193168]" onClick={() => openSociety(s.id)}>Open this apartment</Button></div>
        {s.id === "s1" && s1SyncErr && <div className="mt-3"><Notice tone="error">{s1SyncErr}</Notice></div>}
        {s.id === "s1" && s1Stats && (
          <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-xs">
            <p className="font-semibold text-foreground">
              S1 Legacy Data Check ({s1Stats.reduce((sum, x) => sum + x.taggedNow, 0)} backfilled now)
            </p>
            <ul className="mt-1.5 space-y-1 text-muted-foreground">
              {s1Stats
                .filter((x) =>
                  x.error ||
                  x.rootS1 > 0 ||
                  x.scopedS1 > 0 ||
                  ["financial_reports", "complaints", "society_polls", "society_files", "legal_documents"].includes(x.collection),
                )
                .map((x) => (
                  <li key={x.collection} className="flex items-center justify-between gap-2">
                    <span className="font-mono">{x.collection}</span>
                    {x.error ? (
                      <span className="text-destructive">{x.error}</span>
                    ) : (
                      <span>
                        root {x.rootS1} · scoped {x.scopedS1}
                        {x.taggedNow > 0 ? ` (+${x.taggedNow} tagged)` : ""}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        )}
      </article>)}
    </div>}
    {importing && <FlatExcelImport societyId={importing.id} societyName={importing.name} onClose={() => setImporting(null)} onDone={() => void load()} />}
    {editing && <SocietyForm society={editing === "new" ? undefined : editing} code={editing === "new" ? nextSocietyCode((rows ?? []).map((r) => r.code)) : editing.code} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await load(); }} />}
    {committee && <CommitteeManager society={committee} onClose={() => setCommittee(null)} />}
    {recycleFor && <RecycleBinModal society={recycleFor} onClose={() => setRecycleFor(null)} onRestored={() => void load()} />}
    {resetFor && <ResetTestDataModal society={resetFor} onClose={() => setResetFor(null)} onDone={() => void load()} />}
  </section>;
}

function SocietyForm({ society, code, onClose, onSaved }: { society?: Society | undefined; code: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const runProvision = useServerFn(provisionSociety);
  const [name, setName] = useState(society?.name ?? "");
  const [slug, setSlug] = useState(society?.slug ?? "");
  const [city, setCity] = useState(society?.city ?? "");
  const [flats, setFlats] = useState(String(society?.total_flats ?? ""));
  const [pName, setPName] = useState(society?.president_name ?? "");
  const [pEmail, setPEmail] = useState(society?.president_email ?? "");
  const [status, setStatus] = useState(society?.status ?? "active");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const normalizedSlug = slug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(normalizedSlug)) {
      setBusy(false);
      setError("Web name can use only small letters, numbers and '-'.");
      return;
    }
    const now = new Date().toISOString();
    const values = {
      name: name.trim(),
      slug: normalizedSlug,
      city: city.trim() || null,
      total_flats: Number(flats) || 0,
      president_name: pName.trim() || null,
      president_email: pEmail.trim().toLowerCase() || null,
      status,
      updated_at: now,
    };
    try {
      const db = getFirebaseFirestore();
      const dupSnap = await getDocs(query(collection(db, "societies"), where("slug", "==", normalizedSlug)));
      if (dupSnap.docs.some((d) => d.id !== society?.id)) {
        setBusy(false);
        setError("This web name is already used. Please choose another.");
        return;
      }
      if (society) {
        await updateDoc(doc(db, "societies", society.id), values);
        await setDoc(doc(db, "society_slugs", normalizedSlug), { society_id: society.id, code: society.code, name: values.name, updated_at: now }, { merge: true });
      } else {
        await runProvision({
          data: {
            name: values.name,
            slug: normalizedSlug,
            city: values.city ?? undefined,
            totalFlats: values.total_flats,
            presidentName: values.president_name ?? undefined,
            presidentEmail: values.president_email ?? "",
          },
        });
      }
      setBusy(false);
      await onSaved();
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Could not save society.");
    }
  }
  return <Modal title={society ? `Edit ${code.toUpperCase()}` : `Add society · ${code.toUpperCase()}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4">
      <Field label="Society name" value={name} required onChange={(e) => { setName(e.target.value); if (!society) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)); }} />
      <Field label="Web name (https://sadan.cloud/…)" value={slug} required onChange={(e) => setSlug(e.target.value)} />
      <Field label="City" value={city} onChange={(e) => setCity(e.target.value)} />
      <Field label="Number of flats" type="number" min={0} max={5000} value={flats} required onChange={(e) => setFlats(e.target.value)} />
      <Field label="President name" value={pName} onChange={(e) => setPName(e.target.value)} />
      <Field label="President email" type="email" value={pEmail} onChange={(e) => setPEmail(e.target.value)} />
      {society && <div className="flex gap-4 text-sm"><label className="flex items-center gap-2"><input type="radio" checked={status === "active"} onChange={() => setStatus("active")} />Active</label><label className="flex items-center gap-2"><input type="radio" checked={status === "paused"} onChange={() => setStatus("paused")} />Paused</label></div>}
      {error && <Notice tone="error">{error}</Notice>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : society ? "Save changes" : "Add society"}</Button>
    </form>
  </Modal>;
}

function RecycleBinModal({ society, onClose, onRestored }: { society: Society; onClose: () => void; onRestored: () => void }) {
  const [unlocked, setUnlocked] = useState(false);
  const [password, setPassword] = useState("");
  const [justification, setJustification] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [records, setRecords] = useState<DeletedRecord[] | null>(null);
  const [error, setError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);

  async function refresh() {
    setError("");
    try {
      setRecords(await loadDeletedRecords(society.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load deleted records.");
      setRecords([]);
    }
  }

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setError("");
    const reason = justification.trim();
    if (reason.length < 5) {
      setError("Please enter a brief justification (at least 5 characters) for accessing the Recycle Bin.");
      return;
    }
    if (!password) {
      setError("Please enter your admin password.");
      return;
    }
    setVerifying(true);
    try {
      const user = await getFirebaseUser();
      if (!user?.email) {
        setError("Signed-in admin account has no email/password credentials.");
        return;
      }
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      setPassword("");
      setJustification(reason);
      setUnlocked(true);
      await refresh();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/too-many-requests") {
        setError("Too many failed attempts. Please wait a moment and try again.");
      } else if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") {
        setError("Incorrect password. Please try again.");
      } else {
        setError(err instanceof Error ? err.message : "Could not verify password.");
      }
    } finally {
      setVerifying(false);
    }
  }

  async function handleRestore(record: DeletedRecord) {
    setRestoringId(record.id);
    setError("");
    try {
      await restoreDeletedRecord(record, justification);
      setRecords((prev) =>
        (prev ?? []).map((r) =>
          r.id === record.id
            ? { ...r, restored_at: new Date().toISOString(), restore_reason: justification }
            : r,
        ),
      );
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore record.");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <Modal title={`Recycle Bin · ${society.name}`} onClose={onClose}>
      {!unlocked ? (
        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
            <p>
              Enter your admin account password and a justification to unlock the Recycle Bin for <span className="font-medium text-foreground">{society.name}</span>.
            </p>
          </div>
          <Field
            label="Justification (why is this being accessed?)"
            placeholder="e.g. Restoring accidentally deleted flat 101"
            value={justification}
            required
            autoFocus
            onChange={(e) => setJustification(e.target.value)}
          />
          <Field
            label="Admin password"
            type="password"
            value={password}
            required
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={verifying}>
              {verifying ? "Verifying…" : "Unlock Recycle Bin"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="rounded-lg border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            Reason logged: <span className="font-medium text-foreground">{justification}</span>
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          {records === null && <p className="text-sm text-muted-foreground">Loading deleted records…</p>}
          {records && records.length === 0 && (
            <p className="text-sm text-muted-foreground">No deleted records in the recycle bin.</p>
          )}
          {records && records.length > 0 && (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {records.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg border bg-background p-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium">{r.collection_name}</span>
                      <span className="truncate font-medium">{r.label || r.doc_id}</span>
                      {r.restored_at && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          Restored
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      Deleted {r.deleted_at ? new Date(r.deleted_at).toLocaleString("en-IN") : "unknown"}
                      {r.deleted_by_email ? ` · by ${r.deleted_by_email}` : ""}
                    </p>
                    {r.restored_at && r.restore_reason && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        Restored reason: {r.restore_reason}
                      </p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={restoringId === r.id || Boolean(r.restored_at)}
                    onClick={() => void handleRestore(r)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {r.restored_at ? "Restored" : restoringId === r.id ? "Restoring…" : "Restore"}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

const RESET_TOP_COLLECTIONS = [
  "flat_registrations",
  "flats",
  "payments",
  "expenses",
  "expense_attachments",
  "maintenance_bills",
  "fund_years",
  "change_proposals",
  "complaints",
  "complaint_events",
  "complaint_notifications",
  "announcements",
  "society_polls",
  "society_poll_options",
  "society_poll_votes",
  "society_directory",
  "society_equipment",
  "equipment_service_logs",
  "society_files",
  "recurring_expenses",
  "recurring_entries",
  "financial_reports",
  "gallery_albums",
  "gallery_photos",
  "resident_messages",
  "support_tickets",
] as const;

const RESET_SUBCOLLECTIONS = [
  "deleted_records",
  "announcements",
  "resident_messages",
  "fund_years",
  "society_files",
  "society_directory",
  "society_equipment",
  "society_polls",
  "board",
] as const;

function ResetTestDataModal({ society, onClose, onDone }: { society: Society; onClose: () => void; onDone: () => void }) {
  const [confirmCode, setConfirmCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (confirmCode.trim().toUpperCase() !== society.code.toUpperCase()) {
      setError(`Type ${society.code.toUpperCase()} to confirm resetting test data.`);
      return;
    }
    if (!password) {
      setError("Enter your admin password.");
      return;
    }
    setBusy(true);
    try {
      const user = await getFirebaseUser();
      if (!user?.email) {
        setError("Signed-in admin account has no email/password credentials.");
        return;
      }
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      const db = getFirebaseFirestore();
      let deleted = 0;
      const failedCols: string[] = [];
      const targetId = society.id.trim().toLowerCase();
      const targetCode = society.code.trim().toLowerCase();

      for (const colName of RESET_TOP_COLLECTIONS) {
        try {
          const snap = await getDocsFromServer(collection(db, colName)).catch(() => getDocs(collection(db, colName)));
          for (const d of snap.docs) {
            const rawSid = typeof d.data()["society_id"] === "string" ? d.data()["society_id"].trim().toLowerCase() : "";
            const matches = rawSid ? (rawSid === targetId || rawSid === targetCode) : (targetId === "s1");
            if (!matches) continue;
            await deleteDoc(doc(db, colName, d.id));
            deleted++;
          }
        } catch (colErr) {
          failedCols.push(`${colName}: ${colErr instanceof Error ? colErr.message : "failed"}`);
        }
      }

      for (const subName of RESET_SUBCOLLECTIONS) {
        try {
          const snap = await getDocsFromServer(collection(db, "societies", society.id, subName)).catch(() =>
            getDocs(collection(db, "societies", society.id, subName)),
          );
          for (const d of snap.docs) {
            await deleteDoc(doc(db, "societies", society.id, subName, d.id));
            deleted++;
          }
        } catch (subErr) {
          failedCols.push(`societies/${society.id}/${subName}: ${subErr instanceof Error ? subErr.message : "failed"}`);
        }
      }

      setPassword("");
      setDoneMsg(
        `Reset complete — removed ${deleted} test record${deleted === 1 ? "" : "s"} from ${society.name}. Committee logins and maintenance settings were preserved.` +
        (failedCols.length ? ` (Skipped: ${failedCols.join("; ")})` : ""),
      );
      onDone();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") {
        setError("Incorrect password. Please try again.");
      } else {
        setError(err instanceof Error ? err.message : "Could not reset test data.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Reset Test Data · ${society.name}`} onClose={onClose}>
      {doneMsg ? (
        <div className="space-y-4">
          <Notice tone="ok">{doneMsg}</Notice>
          <Button className="w-full" onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleReset(e)} className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-muted-foreground">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <p>
              This permanently clears test flats, onboarding submissions (<span className="font-medium text-foreground">flat registrations</span>), payments, expenses, proposals, announcements, complaints, and recycle bin items for <span className="font-medium text-foreground">{society.name} ({society.code.toUpperCase()})</span>. Committee logins and maintenance rate settings are kept.
            </p>
          </div>
          <Field
            label={`Type ${society.code.toUpperCase()} to confirm`}
            placeholder={society.code.toUpperCase()}
            value={confirmCode}
            required
            onChange={(e) => setConfirmCode(e.target.value)}
          />
          <Field
            label="Admin password"
            type="password"
            value={password}
            required
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="destructive" className="flex-1" disabled={busy}>
              {busy ? "Resetting…" : "Reset Test Data"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
