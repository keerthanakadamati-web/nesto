import { useState, type ReactNode } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Camera,
  CheckCircle2,
  Droplets,
  HelpCircle,
  ImagePlus,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, PageHero, Panel } from "@/components/app-ui";
import { addDoc, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { triggerPush } from "@/lib/push-client";
import { saveAdministrativeChange } from "@/lib/approval";
import {
  COMPLAINT_MAX_VOICE_DURATION_SEC,
  COMPLAINT_VOICE_SAMPLE_RATE,
  MAX_VOICE_BYTES,
  complaintVoiceStoragePath,
  uploadVoiceAtPath,
} from "@/lib/announcement-voice";
import type { DictationLang } from "@/lib/speech-to-text";
import { SpeakToTypeControl, VoiceNoteBubble, VoiceRecorderBox, type CapturedVoiceClip } from "@/components/voice-note-ui";
import {
  COMMITTEE_QUICK_UPDATES,
  COMPLAINT_QUICK_CHIPS,
  canUploadResolutionPhoto,
  complaintCategories,
  complaintMatches,
  complaintPriorities,
  complaintProgressStep,
  complaintStatuses,
  isOverdue,
  isSupportedRawPhoto,
  resolutionPhotoPrefix,
  resolveEasyComplaintSubmission,
  validateComplaintPhoto,
} from "@/lib/complaint-rules";
import { prepareComplaintPhotos } from "@/lib/complaint-images";
import { societyDocRef } from "@/lib/society-db";
import { complaintQueryOptions } from "@/routes/_authenticated/complaints";
import type { ComplaintRow } from "@/lib/db-types";

async function updateComplaintDoc(complaintId: string, societyId: string | null | undefined, patch: Record<string, unknown>) {
  const db = getFirebaseFirestore();
  const rootRef = doc(db, "complaints", complaintId);
  const rootSnap = await getDoc(rootRef).catch(() => null);
  if (rootSnap?.exists()) {
    await updateDoc(rootRef, patch);
    return;
  }
  await updateDoc(societyDocRef("complaints", complaintId, societyId), patch);
}

type Complaint = ComplaintRow;
const selectClass = "mt-1.5 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground";
function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="block min-w-0 text-sm font-medium text-muted-foreground">{label}<select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>;
}
function TextArea({ label, value, onChange, required = false, placeholder }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; placeholder?: string }) {
  return <label className="block text-sm font-medium text-muted-foreground">{label}<textarea className={`${selectClass} min-h-24`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} required={required} maxLength={10000} /></label>;
}
const dateTime = (date: string) => new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const eventLabels: Record<string, string> = { submitted: "Complaint raised", "committee update": "Committee update", "owner comment": "Comment", "reopening requested": "Asked to reopen", "proposal submitted": "Update sent for approval", "proposal approved": "Update approved", "proposal rejected": "Update rejected" };
const fieldLabels: Record<string, string> = { status: "Status", priority: "Priority", category: "Category", assigned_to: "Assigned to", due_on: "Due date", resolution_details: "Resolution", progress_update: "Update" };
const photoBtnClass = "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-medium text-primary transition hover:bg-primary/10";

const CATEGORY_TILES: readonly {
  value: (typeof complaintCategories)[number];
  short: string;
  icon: typeof Wrench;
}[] = [
  { value: "Water", short: "Water / Plumbing", icon: Droplets },
  { value: "Electricity", short: "Power / Lift", icon: Zap },
  { value: "Maintenance & Repairs", short: "Repairs", icon: Wrench },
  { value: "Cleanliness", short: "Cleaning", icon: Sparkles },
  { value: "Security", short: "Security / Gate", icon: ShieldAlert },
  { value: "Other", short: "Other Help", icon: HelpCircle },
];

async function uploadComplaintPhotos(prefix: string, files: File[]) {
  try {
    const prepared = await prepareComplaintPhotos(files);
    if (prepared.some((f) => !validateComplaintPhoto(f))) {
      return "Choose JPG, PNG or WebP photos up to 5 MB each.";
    }
    const { getStorage, ref, uploadBytes } = await import("firebase/storage");
    const storage = getStorage();
    for (const photo of prepared) {
      const ext = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
      await uploadBytes(ref(storage, `complaint-photos/${prefix}/${crypto.randomUUID()}.${ext}`), photo, {
        contentType: photo.type || "image/jpeg",
      });
    }
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Could not upload photo.";
  }
}

type Values = Record<string, unknown> | null;
function changes(before: Values, after: Values) {
  if (!after) return [];
  return Object.keys(fieldLabels).filter((k) => k !== "progress_update" && k in after && (before ? before[k] !== after[k] : false)).map((k) => `${fieldLabels[k]}: ${before?.[k] ?? "—"} → ${after[k] ?? "—"}`);
}

function appendDictated(current: string, spoken: string) {
  const clean = spoken.trim();
  if (!clean) return current;
  return current.trim() ? `${current.trim()} ${clean}` : clean;
}

function ComplaintProgressSteps({ status, assignedTo }: { status: string; assignedTo?: string | null }) {
  const progress = complaintProgressStep(status);
  const steps = [
    { num: 1, title: "Raised" },
    { num: 2, title: assignedTo ? `Assigned (${assignedTo})` : "Working on it" },
    { num: 3, title: "Fixed" },
  ];
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Current Progress</span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${progress.step === 3 ? "bg-emerald-100 text-emerald-800" : progress.reopened ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"}`}>
          {progress.label}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {steps.map((s) => {
          const active = progress.step >= s.num;
          const isFinal = s.num === 3 && progress.step === 3;
          return (
            <div key={s.num} className="flex flex-col items-center text-center">
              <div
                className={`flex size-7 items-center justify-center rounded-full text-xs font-extrabold ${
                  isFinal
                    ? "bg-emerald-600 text-white"
                    : active
                      ? "bg-[#13234a] text-white"
                      : "border border-slate-300 bg-white text-slate-400"
                }`}
              >
                {active ? "✓" : s.num}
              </div>
              <span className={`mt-1.5 text-[11px] font-semibold leading-tight ${active ? "text-[#13234a]" : "text-slate-400"}`}>
                {s.title}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ComplaintsPage() {
  const { role, userId, societyName, societyId } = useSessionRole();
  const { data, refetch } = useSuspenseQuery(complaintQueryOptions(societyId));
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ status: "", category: "", priority: "", flat: "", date: "" });
  const [comment, setComment] = useState("");
  const [commentClip, setCommentClip] = useState<CapturedVoiceClip | null>(null);
  const [dictationLang, setDictationLang] = useState<DictationLang>("en-IN");
  const [reopen, setReopen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [decisionComments, setDecisionComments] = useState<Record<string, string>>({});
  const [uploadingResolution, setUploadingResolution] = useState(false);
  const complaint = data.complaints.find((c) => c.id === selected);
  const issuePhotos = complaint ? data.photos.filter((p) => p.complaintId === complaint.id && p.kind === "issue") : [];
  const resolutionPhotos = complaint ? data.photos.filter((p) => p.complaintId === complaint.id && p.kind === "resolution") : [];
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  async function refresh() { await refetch(); window.dispatchEvent(new Event("complaints-changed")); window.dispatchEvent(new Event("approvals-changed")); }
  if (!data.allowed) return <main className="p-8"><Notice tone="error">Complaints are not available with your finance-only access.</Notice></main>;
  const shown = data.complaints.filter((c) => complaintMatches(c, filters) && JSON.stringify([c, data.events.filter((e) => e.complaint_id === c.id)]).toLowerCase().includes(search.toLowerCase()));

  async function submitOwnerUpdate(target: Complaint, opts: { text: string; requestReopen: boolean; clip?: CapturedVoiceClip | null }) {
    setBusy(true);
    setError("");
    try {
      const db = getFirebaseFirestore();
      const now = new Date().toISOString();
      const soc = (target as { society_id?: string | null }).society_id ?? societyId ?? null;
      let voice_path: string | null = null;
      let voice_duration_sec: number | null = null;
      if (opts.clip) {
        const storagePath = complaintVoiceStoragePath(soc, target.id, crypto.randomUUID(), opts.clip.ext);
        const up = await uploadVoiceAtPath(storagePath, opts.clip.blob, opts.clip.durationSec, MAX_VOICE_BYTES);
        voice_path = up.path;
        voice_duration_sec = up.durationSec;
      }
      if (opts.requestReopen) {
        await updateComplaintDoc(target.id, soc, { reopen_requested: true, updated_at: now });
      }
      const trimmedText = opts.text.trim() || opts.clip?.transcript.trim() || "";
      await addDoc(collection(db, "complaint_events"), {
        ...(soc ? { society_id: soc } : {}),
        complaint_id: target.id,
        event: opts.requestReopen ? "reopening requested" : "owner comment",
        actor_id: userId ?? "",
        occurred_at: now,
        comment: trimmedText || (voice_path ? "Voice update attached" : null),
        ...(voice_path ? { voice_path, voice_duration_sec } : {}),
      });
      if (opts.clip?.previewUrl) URL.revokeObjectURL(opts.clip.previewUrl);
      setComment("");
      setCommentClip(null);
      setReopen(false);
      await refresh();
    } catch {
      setError("Could not save your update.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen px-3 py-4 md:px-10 md:py-8"><div className="mx-auto max-w-6xl space-y-5">
    <PageHero
      eyebrow={societyName ?? "Your apartment"}
      title="Complaints"
      subtitle="Report society repairs by voice, photo, or 2 quick taps — and track every step."
      actions={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" aria-label="Refresh complaints" onClick={() => refresh()} className="size-9 rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white"><RefreshCw className="size-4" /></Button>
          {!data.committee && <Button size="sm" onClick={() => setCreating(true)} className="rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"><Plus className="mr-1.5 size-4" />Submit complaint</Button>}
        </div>
      }
    />
    {data.committee && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Total complaints", data.complaints.length], ["Open", data.complaints.filter((c) => c.status !== "Resolved").length], ["Overdue", data.complaints.filter((c) => isOverdue(c, today)).length], ["Pending approvals", data.proposals.filter((p) => p.status === "pending").length]].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1.5 text-2xl font-extrabold text-[#13234a] sm:text-3xl">{value}</p></div>)}</div>}
    <Panel className="p-4 sm:p-5"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><label className="block text-xs font-semibold text-slate-600">Search complaints and history<div className="relative mt-1.5"><Search className="absolute left-3 top-3 size-4 text-slate-400" /><input className={`${selectClass} mt-0 pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} /></div></label><Select label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })}><option value="">All statuses</option>{complaintStatuses.map((s) => <option key={s}>{s}</option>)}</Select><Select label="Category" value={filters.category} onChange={(category) => setFilters({ ...filters, category })}><option value="">All categories</option>{complaintCategories.map((s) => <option key={s}>{s}</option>)}</Select>{data.committee && <><Select label="Flat" value={filters.flat} onChange={(flat) => setFilters({ ...filters, flat })}><option value="">All flats</option>{data.flats.map((f) => <option value={f.id} key={f.id}>{f.flat_number}</option>)}</Select><Select label="Priority" value={filters.priority} onChange={(priority) => setFilters({ ...filters, priority })}><option value="">All priorities</option>{complaintPriorities.map((s) => <option key={s}>{s}</option>)}</Select><Field label="Submission date" type="date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} /></>}</div></Panel>
    {error && <Notice tone="error">{error}</Notice>}
    {data.notifications.some((n) => !n.read_at) && <section className="mb-6 border-y border-border py-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">New updates</h2><Button variant="ghost" onClick={async () => { try { const db = getFirebaseFirestore(); const snap = await getDocs(query(collection(db, "complaint_notifications"), where("user_id", "==", userId ?? ""))); const batch = writeBatch(db); const now = new Date().toISOString(); snap.docs.forEach((d) => { if (!d.data()["read_at"]) batch.update(d.ref, { read_at: now }); }); await batch.commit(); await refresh(); } catch (err) { setError(err instanceof Error ? err.message : "Could not mark as read."); } }}>Mark as read</Button></div>{data.notifications.filter((n) => !n.read_at).map((n) => <p className="mt-2 break-words text-sm" key={n.id}>{n.message}</p>)}</section>}
    {!shown.length && <div className="py-12 text-center text-muted-foreground"><MessageSquare className="mx-auto mb-3 size-8" /><p>No complaints found.</p></div>}
    <div className="space-y-3">{shown.map((c) => {
      const step = complaintProgressStep(c.status);
      return <article key={c.id} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-base font-bold text-[#13234a] sm:text-lg">{c.title}</h2><p className="mt-1 text-xs text-slate-500 sm:text-sm">Flat {data.flatNames[c.flat_id] ?? "—"} · Raised by {data.people[c.owner_id]?.split(" — ")[0] ?? "Owner"} · {c.category} · {dateTime(c.submitted_at)}</p></div><span className={`rounded-full border px-3 py-1 text-xs font-bold ${step.step === 3 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-sky-200 bg-sky-50 text-sky-700"}`}>{c.status}</span></div><div className="mt-3.5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-slate-500 sm:text-sm">{c.priority}{c.assigned_to ? ` · Assigned to ${c.assigned_to}` : ""}{isOverdue(c, today) ? " · Overdue" : ""}{c.reopen_requested ? " · Reopening requested" : ""}{c.voice_path ? " · Voice note attached" : ""}{data.proposals.some((p) => p.record_key === c.id && p.status === "pending") ? " · Update waiting for approval" : ""}</p><Button variant="outline" size="sm" className="rounded-xl border-slate-200" onClick={() => { setSelected(c.id); setComment(""); setCommentClip(null); setReopen(false); setError(""); }}>View complaint</Button></div></article>;
    })}</div>
    {complaint && <Modal title={complaint.title} onClose={() => { setSelected(null); setEditing(false); setCommentClip(null); }}><div className="space-y-5">
      <ComplaintProgressSteps status={complaint.status} assignedTo={complaint.assigned_to} />
      <p className="break-words whitespace-pre-wrap text-sm">{complaint.description}</p>
      {complaint.voice_path ? (
        <VoiceNoteBubble
          audioPath={complaint.voice_path}
          durationSec={complaint.voice_duration_sec}
          transcript={complaint.voice_transcript}
        />
      ) : null}
      <dl className="grid grid-cols-2 gap-3 text-sm">{[["Status", complaint.status], ["Priority", complaint.priority], ["Assigned person", complaint.assigned_to || "Not assigned"], ["Due date", complaint.due_on || "Not set"], ["Raised by", data.people[complaint.owner_id] ?? "Owner"], ["Submitted", dateTime(complaint.submitted_at)]].map(([k,v]) => <div className="min-w-0" key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
      {issuePhotos.length > 0 && <div className="grid grid-cols-2 gap-3">{issuePhotos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img className="aspect-square w-full rounded-lg object-cover" src={p.url} alt="Complaint photo" /></a>)}</div>}
      {(complaint.resolution_details || resolutionPhotos.length > 0 || complaint.status === "Resolved") && <section className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Resolution details</h3>{resolutionPhotos.length > 0 && <span className="rounded-md bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">Resolution proof</span>}</div>
        {complaint.resolution_details && <p className="whitespace-pre-wrap text-sm">{complaint.resolution_details}</p>}
        {resolutionPhotos.length > 0 && <div className="grid grid-cols-2 gap-3">{resolutionPhotos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img className="aspect-square w-full rounded-lg border border-border object-cover" src={p.url} alt="Resolution proof photo" /></a>)}</div>}
        {canUploadResolutionPhoto(role, complaint.status) && <div className="pt-1">
          <p className="mb-2 text-xs text-muted-foreground">Upload photo of the resolved issue (optional — large phone photos are auto-resized)</p>
          <div className="flex flex-wrap gap-2">
            <label className={photoBtnClass}><Camera className="size-4" />{uploadingResolution ? "Uploading…" : "Take resolution photo"}<input className="sr-only" type="file" accept="image/*" capture="environment" disabled={uploadingResolution} onChange={async (e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (!files.length) return; setUploadingResolution(true); setError(""); const err = await uploadComplaintPhotos(resolutionPhotoPrefix(complaint.id), files); setUploadingResolution(false); if (err) setError(err); else await refresh(); }} /></label>
            <label className={photoBtnClass}><ImagePlus className="size-4" />{uploadingResolution ? "Uploading…" : "Upload photo"}<input className="sr-only" type="file" multiple accept="image/*" disabled={uploadingResolution} onChange={async (e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (!files.length) return; setUploadingResolution(true); setError(""); const err = await uploadComplaintPhotos(resolutionPhotoPrefix(complaint.id), files); setUploadingResolution(false); if (err) setError(err); else await refresh(); }} /></label>
          </div>
        </div>}
      </section>}
      {!data.committee && complaint.owner_id === userId && complaint.status === "Resolved" && !complaint.reopen_requested && (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <p className="text-sm font-bold text-[#13234a]">Was this problem fixed properly?</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void submitOwnerUpdate(complaint, { text: "Yes, issue fixed. Thank you.", requestReopen: false })}
              className="rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="mr-1.5 size-4" />
              Yes, Issue Fixed
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void submitOwnerUpdate(complaint, { text: "Still not fixed — please reopen and check again.", requestReopen: true })}
              className="rounded-xl border-amber-300 bg-white text-amber-800 hover:bg-amber-50"
            >
              <RotateCcw className="mr-1.5 size-4" />
              Still Not Fixed (Reopen)
            </Button>
          </div>
        </section>
      )}
      {data.committee && <><Button onClick={() => setEditing(!editing)}>{role === "secretary" || role === "treasurer" ? "Propose update" : "Update complaint"}</Button>{editing && <CommitteeForm complaint={complaint} hasResolutionPhoto={resolutionPhotos.length > 0} onSaved={async () => { setEditing(false); await refresh(); }} />}</>}
      <section><h3 className="mb-3 font-semibold">Comments and history</h3><ol className="space-y-3">{data.events.filter((e) => e.complaint_id === complaint.id).map((e) => { const diff = changes(e.previous_values as Values, e.proposed_values as Values); return <li key={e.id} className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-sm"><div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{eventLabels[e.event] ?? e.event}</p><p className="text-xs text-muted-foreground">{dateTime(e.occurred_at)}</p></div><p className="text-xs text-muted-foreground">By {data.people[e.actor_id] ?? "Member"}</p>{e.comment && <p className="whitespace-pre-wrap break-words">{e.comment}</p>}{e.voice_path ? <VoiceNoteBubble audioPath={e.voice_path} durationSec={e.voice_duration_sec} /> : null}{diff.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{diff.map((d) => <li key={d}>{d}</li>)}</ul>}</li>; })}</ol></section>
      {data.committee && data.proposals.filter((p) => p.record_key === complaint.id && p.status === "pending").map((p) => <section key={p.id} className="rounded-lg border border-border p-4"><h3 className="font-semibold">Update waiting for approval</h3><p className="text-xs text-muted-foreground">Sent by {data.people[p.submitted_by] ?? "Member"} · {dateTime(p.submitted_at)}</p><ul className="my-3 list-disc pl-5 text-sm">{changes(p.previous_values as Values, p.proposed_values as Values).map((d) => <li key={d}>{d}</li>)}{(p.proposed_values as Values)?.["progress_update"] ? <li>Update: {String((p.proposed_values as Values)?.["progress_update"])}</li> : null}</ul>{(role === "president" || role === "secretary") && p.submitted_by !== userId && <><Field label="Decision comment (required to reject)" value={decisionComments[p.id] ?? ""} onChange={(e) => setDecisionComments({ ...decisionComments, [p.id]: e.target.value })} /><div className="mt-3 flex gap-2">{[true, false].map((approve) => <Button variant={approve ? "default" : "outline"} key={String(approve)} disabled={busy} onClick={async () => { const decComment = (decisionComments[p.id] ?? "").trim(); if (!approve && !decComment) { setError("Enter a reason before rejecting this update."); return; } setBusy(true); setError(""); try { const db = getFirebaseFirestore(); const now = new Date().toISOString(); if (approve && p.proposed_values && typeof p.proposed_values === "object" && !Array.isArray(p.proposed_values)) { await updateComplaintDoc(complaint.id, p.society_id ?? societyId, { ...p.proposed_values, updated_at: now }); } await updateDoc(doc(db, "change_proposals", p.id), { status: approve ? "approved" : "rejected", reviewed_at: now, reviewed_by: userId ?? null, review_comment: decComment }); await addDoc(collection(db, "complaint_events"), { ...(p.society_id ? { society_id: p.society_id } : {}), complaint_id: complaint.id, event: approve ? "proposal approved" : "proposal rejected", actor_id: userId ?? "", occurred_at: now, comment: decComment || null, previous_values: p.previous_values, proposed_values: p.proposed_values }); await addDoc(collection(db, "change_audit"), { ...(p.society_id ? { society_id: p.society_id } : {}), proposal_id: p.id, event: approve ? "applied" : "rejected", occurred_at: now, actor_id: userId ?? "", comment: decComment || null, proposed_values: p.proposed_values }).catch(() => {}); triggerPush({ eventType: "approval_decided", eventId: p.id, recipientId: p.submitted_by, societyId: p.society_id ?? societyId ?? null, title: `Complaint update ${approve ? "approved" : "rejected"}`, body: complaint.title }); if (approve) { triggerPush({ eventType: "complaint_updated", eventId: `${complaint.id}-${p.id}`, recipientId: complaint.owner_id, societyId: p.society_id ?? societyId ?? null, title: `Complaint: ${String((p.proposed_values as Values)?.["status"] ?? complaint.status)}`, body: complaint.title }); } await refresh(); } catch { setError("Could not decide this update."); } finally { setBusy(false); } }}>{approve ? "Approve" : "Reject"}</Button>)}</div></>}</section>)}
      {!data.committee && complaint.owner_id === userId && <form className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5" onSubmit={async (e) => {
        e.preventDefault();
        if (!comment.trim() && !commentClip) { setError("Write a note, speak, or attach a voice message."); return; }
        await submitOwnerUpdate(complaint, { text: comment, requestReopen: reopen, clip: commentClip });
      }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-bold text-[#13234a]">Send update or voice reply</span>
          <SpeakToTypeControl
            lang={dictationLang}
            onLangChange={setDictationLang}
            onAppendText={(chunk) => setComment((prev) => appendDictated(prev, chunk))}
            disabled={busy}
          />
        </div>
        <TextArea label="Your message (or tap Speak to type above)" value={comment} onChange={setComment} placeholder="Describe what is happening..." />
        <VoiceRecorderBox
          maxDurationSec={COMPLAINT_MAX_VOICE_DURATION_SEC}
          targetSampleRate={COMPLAINT_VOICE_SAMPLE_RATE}
          maxBytes={MAX_VOICE_BYTES}
          lang={dictationLang}
          clip={commentClip}
          onChangeClip={setCommentClip}
          label="Record voice update"
        />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reopen} onChange={(e) => setReopen(e.target.checked)} />Ask committee to reopen this complaint</label>
        <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send update"}</Button>
      </form>}
      {error && <Notice tone="error">{error}</Notice>}{data.committee && <Link to="/approvals" className="text-sm text-primary underline">View all proposals and history</Link>}
    </div></Modal>}
    {creating && <NewComplaint flats={data.flats} onClose={() => setCreating(false)} onSaved={async (id) => { setCreating(false); setSelected(id); await refresh(); }} />}
  </div></main>;
}

function NewComplaint({ flats, onClose, onSaved }: { flats: { id: string; flat_number: string }[]; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const [flatId, setFlatId] = useState(flats[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof complaintCategories)[number]>("Water");
  const [photos, setPhotos] = useState<File[]>([]);
  const [voiceClip, setVoiceClip] = useState<CapturedVoiceClip | null>(null);
  const [dictationLang, setDictationLang] = useState<DictationLang>("en-IN");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());

  const chips = COMPLAINT_QUICK_CHIPS[category] ?? [];

  return <Modal title="Submit complaint" onClose={() => { if (voiceClip?.previewUrl) URL.revokeObjectURL(voiceClip.previewUrl); onClose(); }}><form className="space-y-4" onSubmit={async (e) => {
    e.preventDefault();
    setError("");
    const resolved = resolveEasyComplaintSubmission({
      flatId,
      title,
      description,
      voiceTranscript: voiceClip?.transcript,
      category,
      requestId,
      hasVoice: Boolean(voiceClip),
      hasPhoto: photos.length > 0,
    });
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    if (photos.some((p) => !isSupportedRawPhoto(p))) {
      setError("Please choose image photos under 25 MB each.");
      return;
    }
    setBusy(true);
    try {
      const preparedPhotos = await prepareComplaintPhotos(photos);
      const user = await getFirebaseUser();
      if (!user) { setError("Please sign in again."); return; }
      const db = getFirebaseFirestore();
      const now = new Date().toISOString();
      const { societyId } = await fetchUserRole(user.uid);
      let effectiveSocietyId = societyId;
      if (!effectiveSocietyId && flatId) {
        const flatSnap = await getDoc(doc(db, "flats", flatId)).catch(() => null);
        const flatSoc = flatSnap?.data()?.["society_id"];
        if (typeof flatSoc === "string" && flatSoc.trim()) effectiveSocietyId = flatSoc.trim();
      }
      let voice_path: string | null = null;
      let voice_duration_sec: number | null = null;
      const voice_transcript: string | null = voiceClip?.transcript.trim() || null;
      if (voiceClip) {
        const storagePath = complaintVoiceStoragePath(effectiveSocietyId, requestId, crypto.randomUUID(), voiceClip.ext);
        const up = await uploadVoiceAtPath(storagePath, voiceClip.blob, voiceClip.durationSec, MAX_VOICE_BYTES);
        voice_path = up.path;
        voice_duration_sec = up.durationSec;
      }
      await setDoc(doc(db, "complaints", requestId), {
        flat_id: resolved.flatId,
        ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
        owner_id: user.uid,
        title: resolved.title,
        description: resolved.description,
        category: resolved.category,
        priority: "Normal",
        status: "Submitted",
        ...(voice_path ? { voice_path, voice_duration_sec } : {}),
        ...(voice_transcript ? { voice_transcript } : {}),
        submitted_at: now,
        updated_at: now,
      });
      await addDoc(collection(db, "complaint_events"), {
        ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
        complaint_id: requestId,
        event: "submitted",
        actor_id: user.uid,
        occurred_at: now,
        comment: null,
        ...(voice_path ? { voice_path, voice_duration_sec } : {}),
      });
      const uploadErr = await uploadComplaintPhotos(`${requestId}/${user.uid}`, preparedPhotos);
      if (uploadErr) { setError(`Complaint saved, but photo upload failed: ${uploadErr}`); return; }
      if (voiceClip?.previewUrl) URL.revokeObjectURL(voiceClip.previewUrl);
      triggerPush({
        eventType: "complaint_updated",
        eventId: requestId,
        societyId: effectiveSocietyId ?? null,
        title: "New complaint",
        body: resolved.title,
      });
      await onSaved(requestId);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not submit complaint. Please try again."); } finally { setBusy(false); }
  }}>
    <Select label="Flat number" value={flatId} onChange={setFlatId}>{!flats.length && <option value="">No linked flats</option>}{flats.map((f) => <option value={f.id} key={f.id}>{f.flat_number}</option>)}</Select>

    <div>
      <p className="mb-2 text-sm font-semibold text-[#13234a]">1. Tap issue type</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {CATEGORY_TILES.map((tile) => {
          const Icon = tile.icon;
          const active = category === tile.value;
          return (
            <button
              key={tile.value}
              type="button"
              onClick={() => {
                setCategory(tile.value);
                if (chips.includes(title) || !title.trim()) {
                  setTitle("");
                }
              }}
              className={`flex min-h-14 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                active
                  ? "border-[#13234a] bg-[#13234a] text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span>{tile.short}</span>
            </button>
          );
        })}
      </div>
    </div>

    <div>
      <p className="mb-2 text-sm font-semibold text-[#13234a]">2. Tap a quick option (or write below)</p>
      <div className="flex flex-wrap gap-1.5">
        {chips.map((chip) => {
          const selectedChip = title === chip;
          return (
            <button
              key={chip}
              type="button"
              onClick={() => setTitle(chip)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                selectedChip
                  ? "border-amber-500 bg-amber-100 text-amber-950"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {chip}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5">
        <Field label="Short title (auto-filled when you tap above)" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Example: Kitchen pipe leaking" />
      </div>
    </div>

    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[#13234a]">3. Record voice or speak your problem</p>
        <SpeakToTypeControl
          lang={dictationLang}
          onLangChange={setDictationLang}
          onAppendText={(chunk) => setDescription((prev) => appendDictated(prev, chunk))}
          disabled={busy}
        />
      </div>
      <VoiceRecorderBox
        maxDurationSec={COMPLAINT_MAX_VOICE_DURATION_SEC}
        targetSampleRate={COMPLAINT_VOICE_SAMPLE_RATE}
        maxBytes={MAX_VOICE_BYTES}
        lang={dictationLang}
        clip={voiceClip}
        onChangeClip={setVoiceClip}
        label="Record voice complaint"
        hint="Speak in Telugu, Hindi, or English (no typing needed)"
      />
      <TextArea
        label="Details (optional if you recorded voice or added a photo)"
        value={description}
        onChange={setDescription}
        placeholder="Tap 'Speak to type' above or type here..."
      />
    </div>

    <div className="text-sm text-muted-foreground">
      <span className="font-semibold text-[#13234a]">4. Photo of problem (optional)</span>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={photoBtnClass}><Camera className="size-4" />Take photo<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={(e) => { const f = Array.from(e.target.files ?? []); setPhotos((p) => [...p, ...f]); e.target.value = ""; }} /></label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-input bg-card px-3 py-2 font-medium text-foreground"><ImagePlus className="size-4" />Choose from gallery<input className="sr-only" type="file" multiple accept="image/*" onChange={(e) => { const f = Array.from(e.target.files ?? []); setPhotos((p) => [...p, ...f]); e.target.value = ""; }} /></label>
      </div>
      {photos.length > 0 && <p className="mt-2 text-foreground">{photos.length} photo{photos.length > 1 ? "s" : ""} added · <button type="button" className="underline" onClick={() => setPhotos([])}>Remove</button></p>}
    </div>
    {error && <Notice tone="error">{error}</Notice>}
    <Button className="min-h-11 w-full text-sm font-bold" type="submit" disabled={busy || !flatId}>{busy ? "Submitting…" : "Submit complaint"}</Button>
  </form></Modal>;
}

function CommitteeForm({ complaint, hasResolutionPhoto, onSaved }: { complaint: Complaint; hasResolutionPhoto: boolean; onSaved: () => Promise<void> }) {
  const { role, userId, societyId } = useSessionRole();
  const [values, setValues] = useState({ category: complaint.category, status: complaint.status, priority: complaint.priority, assigned_to: complaint.assigned_to ?? "", due_on: complaint.due_on ?? "", progress_update: "", resolution_details: complaint.resolution_details ?? "" });
  const [resolutionPhotos, setResolutionPhotos] = useState<File[]>([]);
  const [dictationLang, setDictationLang] = useState<DictationLang>("en-IN");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const set = (key: keyof typeof values, value: string) => setValues({ ...values, [key]: value });
  return <form className="space-y-3 border-y border-border py-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try {
    if (values.status === "Resolved" && !hasResolutionPhoto && resolutionPhotos.length === 0) {
      setError("Please upload a photo of the resolved issue before marking it Resolved.");
      setBusy(false);
      return;
    }
    if (resolutionPhotos.some((p) => !isSupportedRawPhoto(p))) { setError("Please choose image photos under 25 MB each."); setBusy(false); return; }
    if (resolutionPhotos.length > 0 && canUploadResolutionPhoto(role, values.status)) {
      const uploadErr = await uploadComplaintPhotos(resolutionPhotoPrefix(complaint.id), resolutionPhotos);
      if (uploadErr) { setError(uploadErr); setBusy(false); return; }
    }
    const previousValues = {
      category: complaint.category,
      status: complaint.status,
      priority: complaint.priority,
      assigned_to: complaint.assigned_to ?? null,
      due_on: complaint.due_on ?? null,
      resolution_details: complaint.resolution_details ?? null,
    };
    const update = { ...values, assigned_to: values.assigned_to || null, due_on: values.due_on || null, resolution_details: values.resolution_details || null, updated_at: new Date().toISOString() };
    const effectiveSocId = (complaint as { society_id?: string | null }).society_id ?? societyId ?? null;
    const r = await saveAdministrativeChange({ module: "complaints", action: "update", key: complaint.id, values: update, previousValues }, async () => {
      await updateComplaintDoc(complaint.id, effectiveSocId, { ...update, reopen_requested: false });
      return { error: null };
    });
    if (r.error) { setError(r.error.message); return; }
    const db = getFirebaseFirestore();
    const now = new Date().toISOString();
    await addDoc(collection(db, "complaint_events"), {
      ...(effectiveSocId ? { society_id: effectiveSocId } : {}),
      complaint_id: complaint.id,
      event: r.pending ? "proposal submitted" : "committee update",
      actor_id: userId ?? "",
      occurred_at: now,
      comment: values.progress_update.trim() || null,
      previous_values: previousValues,
      proposed_values: update,
    }).catch(() => {});
    if (!r.pending) {
      triggerPush({
        eventType: "complaint_updated",
        eventId: `${complaint.id}-${now}`,
        recipientId: complaint.owner_id,
        societyId: effectiveSocId,
        title: `Complaint: ${values.status}`,
        body: complaint.title,
      });
    }
    await onSaved();
  } catch { setError("Could not save this complaint update."); } finally { setBusy(false); } }}>
    <Select label="Category" value={values.category} onChange={(v) => set("category", v)}>{complaintCategories.map((c) => <option key={c}>{c}</option>)}</Select><Select label="Status" value={values.status} onChange={(v) => set("status", v)}>{complaintStatuses.map((c) => <option key={c}>{c}</option>)}</Select><Select label="Priority" value={values.priority} onChange={(v) => set("priority", v)}>{complaintPriorities.map((c) => <option key={c}>{c}</option>)}</Select><Field label="Assigned person" value={values.assigned_to} onChange={(e) => set("assigned_to", e.target.value)} /><Field label="Due date" type="date" value={values.due_on} onChange={(e) => set("due_on", e.target.value)} />
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">Quick committee reply</span>
        <SpeakToTypeControl
          lang={dictationLang}
          onLangChange={setDictationLang}
          onAppendText={(chunk) => set("progress_update", appendDictated(values.progress_update, chunk))}
          disabled={busy}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {COMMITTEE_QUICK_UPDATES.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => set("progress_update", preset)}
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            {preset}
          </button>
        ))}
      </div>
      <TextArea label="Committee response / progress update" value={values.progress_update} onChange={(v) => set("progress_update", v)} />
    </div>
    <TextArea label="Resolution details" value={values.resolution_details} onChange={(v) => set("resolution_details", v)} />
    {canUploadResolutionPhoto(role, values.status) && <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground"><p className="font-medium text-foreground">{hasResolutionPhoto ? "Add more resolution photos (optional)" : "Upload photo of the resolved issue *"}</p><div className="mt-2 flex flex-wrap gap-2"><label className={photoBtnClass}><Camera className="size-4" />Take photo<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={(e) => { const f = Array.from(e.target.files ?? []); setResolutionPhotos((p) => [...p, ...f]); e.target.value = ""; }} /></label><label className={photoBtnClass}><ImagePlus className="size-4" />Choose from gallery<input className="sr-only" type="file" multiple accept="image/*" onChange={(e) => { const f = Array.from(e.target.files ?? []); setResolutionPhotos((p) => [...p, ...f]); e.target.value = ""; }} /></label></div>{resolutionPhotos.length > 0 && <p className="mt-2 text-foreground">{resolutionPhotos.length} resolution photo{resolutionPhotos.length > 1 ? "s" : ""} selected · <button type="button" className="underline" onClick={() => setResolutionPhotos([])}>Remove</button></p>}</div>}
    {error && <Notice tone="error">{error}</Notice>}<Button type="submit" disabled={busy}>{busy ? "Saving…" : role === "secretary" || role === "treasurer" ? "Submit for President approval" : "Save update"}</Button>
  </form>;
}
