import { useState, type ReactNode } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, RefreshCw, Search, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, Panel } from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { useSessionRole } from "@/lib/session";
import { saveAdministrativeChange } from "@/lib/approval";
import { complaintCategories, complaintInput, complaintMatches, complaintPriorities, complaintStatuses, isOverdue } from "@/lib/complaint-rules";
import { complaintOptions } from "@/routes/_authenticated/complaints";
import type { Database } from "@/integrations/supabase/types";

type Complaint = Database["public"]["Tables"]["complaints"]["Row"];
const selectClass = "mt-1.5 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground";
function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="block min-w-0 text-sm font-medium text-muted-foreground">{label}<select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>;
}
function TextArea({ label, value, onChange, required = false }: { label: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  return <label className="block text-sm font-medium text-muted-foreground">{label}<textarea className={`${selectClass} min-h-28`} value={value} onChange={(e) => onChange(e.target.value)} required={required} maxLength={10000} /></label>;
}
const dateTime = (date: string) => new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const eventLabels: Record<string, string> = { submitted: "Complaint raised", "committee update": "Committee update", "owner comment": "Comment", "reopening requested": "Asked to reopen", "proposal submitted": "Update sent for approval", "proposal approved": "Update approved", "proposal rejected": "Update rejected" };
const fieldLabels: Record<string, string> = { status: "Status", priority: "Priority", category: "Category", assigned_to: "Assigned to", due_on: "Due date", resolution_details: "Resolution", progress_update: "Update" };
type Values = Record<string, unknown> | null;
function changes(before: Values, after: Values) {
  if (!after) return [];
  return Object.keys(fieldLabels).filter((k) => k !== "progress_update" && k in after && (before ? before[k] !== after[k] : false)).map((k) => `${fieldLabels[k]}: ${before?.[k] ?? "—"} → ${after[k] ?? "—"}`);
}

export function ComplaintsPage() {
  const { data, refetch } = useSuspenseQuery(complaintOptions);
  const { role, userId } = useSessionRole();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ status: "", category: "", priority: "", flat: "", date: "" });
  const [comment, setComment] = useState("");
  const [reopen, setReopen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [decisionComments, setDecisionComments] = useState<Record<string, string>>({});
  const complaint = data.complaints.find((c) => c.id === selected);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  async function refresh() { await refetch(); window.dispatchEvent(new Event("complaints-changed")); window.dispatchEvent(new Event("approvals-changed")); }
  if (!data.allowed) return <main className="p-8"><Notice tone="error">Complaints are not available with your finance-only access.</Notice></main>;
  const shown = data.complaints.filter((c) => complaintMatches(c, filters) && JSON.stringify([c, data.events.filter((e) => e.complaint_id === c.id)]).toLowerCase().includes(search.toLowerCase()));
  return <main className="min-h-screen px-4 py-8 md:px-10"><div className="mx-auto max-w-6xl">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm text-muted-foreground">LABANYA ENCLAVE</p><h1 className="font-display text-3xl font-bold">{data.committee ? "Complaints" : "My complaints"}</h1></div><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Refresh complaints" onClick={() => refresh()}><RefreshCw className="size-4" /></Button>{!data.committee && <Button onClick={() => setCreating(true)}><Plus className="mr-2 size-4" />Submit complaint</Button>}</div></header>
    {data.committee && <div className="my-6 grid grid-cols-2 gap-4 lg:grid-cols-4">{[["Total complaints", data.complaints.length], ["Open", data.complaints.filter((c) => c.status !== "Resolved").length], ["Overdue", data.complaints.filter((c) => isOverdue(c, today)).length], ["Pending approvals", data.proposals.filter((p) => p.status === "pending").length]].map(([label, value]) => <div key={label} className="border-b border-border pb-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-3xl font-bold">{value}</p></div>)}</div>}
    <div className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><label className="block text-sm text-muted-foreground">Search complaints and history<div className="relative mt-1.5"><Search className="absolute left-3 top-3 size-4" /><input className={`${selectClass} mt-0 pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} /></div></label><Select label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })}><option value="">All statuses</option>{complaintStatuses.map((s) => <option key={s}>{s}</option>)}</Select><Select label="Category" value={filters.category} onChange={(category) => setFilters({ ...filters, category })}><option value="">All categories</option>{complaintCategories.map((s) => <option key={s}>{s}</option>)}</Select>{data.committee && <><Select label="Flat" value={filters.flat} onChange={(flat) => setFilters({ ...filters, flat })}><option value="">All flats</option>{data.flats.map((f) => <option value={f.id} key={f.id}>{f.flat_number}</option>)}</Select><Select label="Priority" value={filters.priority} onChange={(priority) => setFilters({ ...filters, priority })}><option value="">All priorities</option>{complaintPriorities.map((s) => <option key={s}>{s}</option>)}</Select><Field label="Submission date" type="date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} /></>}</div>
    {error && <Notice tone="error">{error}</Notice>}
    {data.notifications.some((n) => !n.read_at) && <section className="mb-6 border-y border-border py-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">New updates</h2><Button variant="ghost" onClick={async () => { const r = await supabase.rpc("read_complaint_notifications"); if (r.error) setError(r.error.message); else await refresh(); }}>Mark as read</Button></div>{data.notifications.filter((n) => !n.read_at).map((n) => <p className="mt-2 break-words text-sm" key={n.id}>{n.message} · Email: {n.email_status === "accepted" ? "Accepted by Gmail; delivery not confirmed" : n.email_status}{n.email_error ? ` · ${n.email_error}` : ""}</p>)}</section>}
    {!shown.length && <div className="py-12 text-center text-muted-foreground"><MessageSquare className="mx-auto mb-3 size-8" /><p>No complaints found.</p></div>}
    <div className="space-y-3">{shown.map((c) => <article key={c.id} className="rounded-lg border border-border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="break-words text-lg font-semibold">{c.title}</h2><p className="mt-1 text-sm text-muted-foreground">Flat {data.flats.find((f) => f.id === c.flat_id)?.flat_number ?? "—"} · {c.category} · {dateTime(c.submitted_at)}</p></div><span className="rounded-md bg-accent px-3 py-1 text-sm font-medium text-accent-foreground">{c.status}</span></div><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{c.priority}{c.assigned_to ? ` · Assigned to ${c.assigned_to}` : ""}{isOverdue(c, today) ? " · Overdue" : ""}{c.reopen_requested ? " · Reopening requested" : ""}{data.proposals.some((p) => p.record_key === c.id && p.status === "pending") ? " · Change awaiting President approval" : ""}</p><Button variant="outline" onClick={() => { setSelected(c.id); setComment(""); setReopen(false); setError(""); }}>View complaint</Button></div></article>)}</div>
    {complaint && <Modal title={complaint.title} onClose={() => { setSelected(null); setEditing(false); }}><div className="space-y-5"><p className="break-words whitespace-pre-wrap text-sm">{complaint.description}</p><dl className="grid grid-cols-2 gap-3 text-sm">{[["Status", complaint.status], ["Priority", complaint.priority], ["Assigned person", complaint.assigned_to || "Not assigned"], ["Due date", complaint.due_on || "Not set"], ["Submitted", dateTime(complaint.submitted_at)], ["Complaint ID", complaint.id]].map(([k,v]) => <div className="min-w-0" key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>{complaint.resolution_details && <section><h3 className="font-semibold">Resolution details</h3><p className="whitespace-pre-wrap text-sm">{complaint.resolution_details}</p></section>}<div className="grid grid-cols-2 gap-3">{data.photos.filter((p) => p.complaintId === complaint.id).map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img className="aspect-square w-full rounded-lg object-cover" src={p.url} alt="Complaint photo" /></a>)}</div>
      {data.committee && <><Button onClick={() => setEditing(!editing)}>{role === "secretary" ? "Propose update" : "Update complaint"}</Button>{editing && <CommitteeForm complaint={complaint} onSaved={async () => { setEditing(false); await refresh(); }} />}</>}
      <section><h3 className="mb-3 font-semibold">Comments and history</h3><ol className="space-y-4">{data.events.filter((e) => e.complaint_id === complaint.id).map((e) => <li key={e.id} className="border-l-2 border-border pl-3 text-sm"><p className="font-medium">{e.event}</p><p className="break-words text-xs text-muted-foreground">{dateTime(e.occurred_at)} · {e.actor_id}</p>{e.comment && <p className="mt-1 whitespace-pre-wrap break-words">{e.comment}</p>}{e.proposed_values && <details className="mt-2"><summary className="cursor-pointer text-muted-foreground">Record details</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{JSON.stringify(e.proposed_values, null, 2)}</pre></details>}</li>)}</ol></section>
      {data.committee && data.proposals.filter((p) => p.record_key === complaint.id).map((p) => <section key={p.id} className="border-t border-border pt-4"><h3 className="font-semibold">Proposal: {p.status}</h3><p className="break-words text-xs text-muted-foreground">{p.submitted_email} · {dateTime(p.submitted_at)}</p><pre className="my-3 whitespace-pre-wrap break-words text-xs">{JSON.stringify(p.proposed_values, null, 2)}</pre>{p.review_comment && <p className="text-sm">President comment: {p.review_comment}</p>}{role === "president" && p.status === "pending" && p.submitted_by !== userId && <><Field label="Decision comment (required to reject)" value={decisionComments[p.id] ?? ""} onChange={(e) => setDecisionComments({ ...decisionComments, [p.id]: e.target.value })} /><div className="mt-3 flex gap-2">{[true, false].map((approve) => <Button variant={approve ? "default" : "outline"} key={String(approve)} disabled={busy} onClick={async () => { setBusy(true); setError(""); try { const r = await supabase.rpc("decide_change", { _id: p.id, _approve: approve, _comment: decisionComments[p.id] ?? "" }); if (r.error) setError(r.error.message); else await refresh(); } catch { setError("Could not decide this proposal."); } finally { setBusy(false); } }}>{approve ? "Approve" : "Reject"}</Button>)}</div></>}</section>)}
      {!data.committee && <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { const r = await supabase.rpc("comment_on_complaint", { _id: complaint.id, _comment: comment, _reopen: reopen, _request: crypto.randomUUID() }); if (r.error) setError(r.error.message); else { setComment(""); setReopen(false); await refresh(); } } catch { setError("Could not save your comment."); } finally { setBusy(false); } }}><TextArea label="Add a comment" value={comment} onChange={setComment} required /><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reopen} onChange={(e) => setReopen(e.target.checked)} />Request reopening</label><Button type="submit" disabled={busy}>Send comment</Button></form>}
      {error && <Notice tone="error">{error}</Notice>}{data.committee && <Link to="/approvals" className="text-sm text-primary underline">View all proposals and history</Link>}
    </div></Modal>}
    {creating && <NewComplaint flats={data.flats} onClose={() => setCreating(false)} onSaved={async (id) => { setCreating(false); setSelected(id); await refresh(); }} />}
  </div></main>;
}

function NewComplaint({ flats, onClose, onSaved }: { flats: { id: string; flat_number: string }[]; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const [flatId, setFlatId] = useState(flats[0]?.id ?? "");
  const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [category, setCategory] = useState<string>("Other");
  const [photos, setPhotos] = useState<File[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  return <Modal title="Submit complaint" onClose={onClose}><form className="space-y-4" onSubmit={async (e) => {
    e.preventDefault(); setError(""); const input = complaintInput.safeParse({ flatId, title, description, category, requestId });
    if (!input.success) { setError("Choose your flat and enter a title, description and category."); return; }
    if (photos.some((p) => !["image/jpeg", "image/png", "image/webp"].includes(p.type) || p.size > 5 * 1024 * 1024)) { setError("Choose JPG, PNG or WebP photos up to 5 MB each."); return; }
    setBusy(true);
    try {
      const r = await supabase.rpc("submit_complaint", { _flat: flatId, _title: title, _description: description, _category: category, _request: requestId });
      if (r.error || !r.data) { setError(r.error?.message ?? "Could not submit complaint."); return; }
      const session = await supabase.auth.getUser(); if (!session.data.user) { setError("Complaint saved. Sign in again to upload photos."); return; }
      for (const photo of photos) { const ext = photo.type === "image/jpeg" ? "jpg" : photo.type === "image/png" ? "png" : "webp"; const uploaded = await supabase.storage.from("complaint-photos").upload(`${r.data}/${session.data.user.id}/${crypto.randomUUID()}.${ext}`, photo); if (uploaded.error) { setError("Complaint saved, but a photo could not be uploaded. Please try again."); return; } }
      await onSaved(r.data);
    } catch { setError("Could not submit complaint. Please try again."); } finally { setBusy(false); }
  }}><Select label="Flat number" value={flatId} onChange={setFlatId}>{!flats.length && <option value="">No linked flats</option>}{flats.map((f) => <option value={f.id} key={f.id}>{f.flat_number}</option>)}</Select><Field label="Title" value={title} required maxLength={200} onChange={(e) => setTitle(e.target.value)} /><TextArea label="Description" value={description} onChange={setDescription} required /><Select label="Category" value={category} onChange={setCategory}>{complaintCategories.map((c) => <option key={c}>{c}</option>)}</Select><label className="block text-sm text-muted-foreground">Photos (optional)<input className="mt-2 block w-full text-sm" type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhotos(Array.from(e.target.files ?? []))} /></label>{error && <Notice tone="error">{error}</Notice>}<Button className="w-full" type="submit" disabled={busy || !flatId}>{busy ? "Submitting…" : "Submit complaint"}</Button></form></Modal>;
}

function CommitteeForm({ complaint, onSaved }: { complaint: Complaint; onSaved: () => Promise<void> }) {
  const { role } = useSessionRole();
  const [values, setValues] = useState({ category: complaint.category, status: complaint.status, priority: complaint.priority, assigned_to: complaint.assigned_to ?? "", due_on: complaint.due_on ?? "", progress_update: "", resolution_details: complaint.resolution_details ?? "" });
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const set = (key: keyof typeof values, value: string) => setValues({ ...values, [key]: value });
  return <form className="space-y-3 border-y border-border py-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try {
    const update = { ...values, assigned_to: values.assigned_to || null, due_on: values.due_on || null, resolution_details: values.resolution_details || null };
    const r = await saveAdministrativeChange({ module: "complaints", action: "update", key: complaint.id, values: update }, () => supabase.from("complaints").update(update).eq("id", complaint.id).eq("updated_at", complaint.updated_at).select("id").then((result) => ({ error: result.error ?? (result.data?.length ? null : { message: "Complaint changed. Refresh and try again." }) })));
    if (r.error) setError(r.error.message); else await onSaved();
  } catch { setError("Could not save this complaint update."); } finally { setBusy(false); } }}>
    <Select label="Category" value={values.category} onChange={(v) => set("category", v)}>{complaintCategories.map((c) => <option key={c}>{c}</option>)}</Select><Select label="Status" value={values.status} onChange={(v) => set("status", v)}>{complaintStatuses.map((c) => <option key={c}>{c}</option>)}</Select><Select label="Priority" value={values.priority} onChange={(v) => set("priority", v)}>{complaintPriorities.map((c) => <option key={c}>{c}</option>)}</Select><Field label="Assigned person" value={values.assigned_to} onChange={(e) => set("assigned_to", e.target.value)} /><Field label="Due date" type="date" value={values.due_on} onChange={(e) => set("due_on", e.target.value)} /><TextArea label="Committee response / progress update" value={values.progress_update} onChange={(v) => set("progress_update", v)} /><TextArea label="Resolution details" value={values.resolution_details} onChange={(v) => set("resolution_details", v)} />{error && <Notice tone="error">{error}</Notice>}<Button type="submit" disabled={busy}>{busy ? "Saving…" : role === "secretary" ? "Submit for President approval" : "Save update"}</Button>
  </form>;
}