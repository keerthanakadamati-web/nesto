import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { addDoc, updateDoc } from "firebase/firestore";
import { AnnouncementCard, AUDIENCE_OPTIONS, CATEGORIES, isElectedMember, isOldAnnouncement, loadAnnouncements, type Announcement, type AnnouncementAudience } from "@/components/announcements-ui";
import { Field, Modal, Notice, PageHero, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { societyCol, societyDocRef } from "@/lib/society-db";
import { backupAndDelete } from "@/lib/recycle-bin";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { usePortalMode } from "@/lib/portal-mode";
import { triggerPush } from "@/lib/push-client";
import { canSubmitChanges, isCommittee } from "@/lib/permissions";
import { saveAdministrativeChange } from "@/lib/approval";

export const Route = createFileRoute("/_authenticated/announcements")({
  head: () => ({
    meta: [
      { title: "Announcements — SadanCloud" },
      { name: "description", content: "Notices from your apartment committee." },
      { property: "og:title", content: "Announcements — SadanCloud" },
      { property: "og:description", content: "Notices from your apartment committee." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Announcements,
});

function Announcements() {
  const { role, loading, userId, societyId, societyName, joinedDate } = useSessionRole();
  const portal = usePortalMode();
  const isAdmin = isCommittee(role);
  const isTenantView = role === "resident" && portal.mode === "tenant";
  const [message, setMessage] = useState("");
  const [cleaningOld, setCleaningOld] = useState(false);
  const [items, setItems] = useState<Announcement[]>([]);
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const [canSeeCommittee, setCanSeeCommittee] = useState(false);
  const [filter, setFilter] = useState<"all_tabs" | AnnouncementAudience>("all_tabs");

  const refresh = useCallback(async () => {
    const elected = !isAdmin && !isTenantView ? await isElectedMember(userId, societyId) : false;
    const list = await loadAnnouncements(!isAdmin, undefined, societyId, {
      isCommittee: isAdmin,
      isElected: elected,
      isTenantView,
      sinceDate: isAdmin ? null : joinedDate,
    });
    setItems(list);
    setCanSeeCommittee(isCommittee(role));
  }, [isAdmin, isTenantView, role, userId, societyId, joinedDate]);

  useEffect(() => {
    if (!loading && !portal.loading) refresh();
  }, [loading, portal.loading, refresh]);

  const oldItems = isAdmin ? items.filter((a) => isOldAnnouncement(a)) : [];

  async function remove(a: Announcement) {
    if (!window.confirm(`Delete "${a.title}"?`)) return;
    const result = await saveAdministrativeChange(
      { module: "announcements", action: "delete", key: a.id, values: {} },
      async () => {
        await backupAndDelete({ societyId, collectionName: "announcements", docId: a.id, useSocietySubcol: true, label: a.title });
        return { error: null };
      },
    );
    setMessage(result.error?.message ?? (result.pending ? "Deletion submitted for President approval." : "Announcement deleted."));
    refresh();
  }

  async function removeOld() {
    if (!oldItems.length || cleaningOld) return;
    if (!window.confirm(`Delete ${oldItems.length} old announcement${oldItems.length === 1 ? "" : "s"} from before today? They will be backed up in Proposals / History.`)) return;
    setCleaningOld(true);
    setMessage("");
    let deleted = 0;
    try {
      for (const a of oldItems) {
        const res = await saveAdministrativeChange(
          { module: "announcements", action: "delete", key: a.id, values: {} },
          async () => {
            await backupAndDelete({ societyId, collectionName: "announcements", docId: a.id, useSocietySubcol: true, label: a.title });
            return { error: null };
          },
        );
        if (!res.error) deleted++;
      }
      setMessage(`Deleted ${deleted} old announcement${deleted === 1 ? "" : "s"}.`);
    } finally {
      setCleaningOld(false);
      await refresh();
    }
  }

  const visibleItems = filter === "all_tabs" ? items : items.filter((a) => a.audience === filter);

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHero
          eyebrow={societyName ?? "Your apartment"}
          title="Announcements"
          subtitle="Official notices, meetings & maintenance alerts."
          actions={
            isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                {oldItems.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={cleaningOld}
                    onClick={removeOld}
                    className="rounded-xl bg-rose-500/90 px-3 text-xs font-bold text-white hover:bg-rose-500"
                  >
                    {cleaningOld ? "Deleting…" : `Delete old (${oldItems.length})`}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setEditing("new")}
                  className="rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                >
                  + New notice
                </Button>
              </div>
            ) : null
          }
        />
        {canSeeCommittee ? (
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-sm" role="tablist" aria-label="Filter announcements by audience">
            {([
              ["all_tabs", "All"],
              ["all", "All Users"],
              ["owners", "Owners & Committee"],
              ["elected", "Committee + Elected"],
              ["committee", "Committee Only"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={
                  filter === key
                    ? "rounded-xl bg-[#13234a] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm"
                    : "rounded-xl px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-[#13234a]"
                }
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
        {message ? <Notice tone="ok">{message}</Notice> : null}
        {visibleItems.length === 0 ? (
          <Panel className="mt-8">
            <p className="text-muted-foreground">
              {filter === "committee" ? "No committee announcements yet." : "No announcements yet."}
            </p>
          </Panel>
        ) : (
          visibleItems.map((a) => (
            <Panel key={a.id} className="mt-6">
              <AnnouncementCard a={a} />
              {isAdmin ? (
                <div className="mt-4 flex gap-2">
                  <QuietButton onClick={() => setEditing(a)}>Edit</QuietButton>
                  <QuietButton onClick={() => remove(a)} className="text-destructive">Delete</QuietButton>
                </div>
              ) : null}
            </Panel>
          ))
        )}
      </div>
      {isAdmin && editing ? (
        <AnnouncementForm
          initial={editing === "new" ? null : editing}
          defaultAudience={filter === "committee" ? "committee" : "all"}
          canTargetCommittee={canSeeCommittee}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      ) : null}
    </main>
  );
}

function AnnouncementForm({
  initial,
  defaultAudience,
  canTargetCommittee,
  onClose,
  onSaved,
}: {
  initial: Announcement | null;
  defaultAudience: AnnouncementAudience;
  canTargetCommittee: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { userId, societyId: sessionSocietyId } = useSessionRole();
  const today = new Date().toISOString().slice(0, 10);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [category, setCategory] = useState(initial?.category ?? CATEGORIES[0]);
  const [audience, setAudience] = useState<AnnouncementAudience>(initial?.audience ?? defaultAudience);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [date, setDate] = useState(initial?.event_date ?? today);
  const [time, setTime] = useState(initial?.event_time?.slice(0, 5) ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [expires, setExpires] = useState(initial?.expires_on ?? "");
  const [published, setPublished] = useState(initial?.published ?? true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Please enter a title.");
    setSaving(true);
    setError("");
    const row = {
      title: title.trim(),
      category,
      audience: canTargetCommittee ? audience : "all",
      description: description.trim(),
      event_date: date,
      event_time: time || null,
      location: location.trim() || null,
      expires_on: expires || null,
      published,
      updated_at: new Date().toISOString(),
    };
    const { error: err } = await saveAdministrativeChange(
      { module: "announcements", action: initial ? "update" : "create", key: initial?.id, values: row },
      async () => {
        const resolvedSocietyId = sessionSocietyId ?? (userId ? (await fetchUserRole(userId)).societyId : null);
        let annId = initial?.id ?? "";
        if (initial) {
          await updateDoc(societyDocRef("announcements", initial.id, resolvedSocietyId), row);
        } else {
          const added = await addDoc(societyCol("announcements", resolvedSocietyId), {
            ...row,
            ...(resolvedSocietyId ? { society_id: resolvedSocietyId } : {}),
            created_at: new Date().toISOString(),
          });
          annId = added.id;
        }
        if (published && annId) {
          triggerPush({
            eventType: "announcement_published",
            eventId: annId,
            societyId: resolvedSocietyId ?? null,
            audience: row.audience,
            title: row.audience === "committee" ? "Committee notice" : "New announcement",
            body: row.title,
          });
        }
        return { error: null };
      },
    );
    setSaving(false);
    if (err) return setError("Could not save. Please try again.");
    onSaved();
  }

  const inputClass =
    "mt-1.5 w-full rounded-2xl bg-muted px-4 py-3 text-base text-foreground ring-1 ring-input outline-none focus:ring-2 focus:ring-ring";

  return (
    <Modal title={initial ? "Edit announcement" : "New announcement"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {canTargetCommittee ? (
          <div className="block">
            <span className="text-sm font-medium text-muted-foreground">Send to</span>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Announcement audience">
              {AUDIENCE_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={audience === value}
                  onClick={() => setAudience(value)}
                  className={
                    audience === value
                      ? "rounded-xl border border-sidebar-border bg-sidebar-accent px-3 py-2.5 text-left text-xs font-semibold text-sidebar-accent-foreground ring-2 ring-sidebar-border"
                      : "rounded-xl bg-muted px-3 py-2.5 text-left text-xs font-medium text-muted-foreground ring-1 ring-input hover:text-foreground"
                  }
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {AUDIENCE_OPTIONS.find((o) => o.value === audience)?.hint}
            </p>
          </div>
        ) : null}
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <label className="block">
          <span className="text-sm font-medium text-muted-foreground">Category</span>
          <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-muted-foreground">Description</span>
          <textarea className={inputClass} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          <Field label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <Field label="Location (optional)" value={location} onChange={(e) => setLocation(e.target.value)} />
        <Field
          label="Expiry date (optional)"
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
          hint="Owners stop seeing it after this date."
        />
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          {audience === "committee" ? "Publish (committee members can see it)" : "Publish (owners can see it)"}
        </label>
        <Notice tone="error">{error}</Notice>
        <PrimaryButton type="submit" disabled={saving} className="w-full">
          {saving ? "Saving…" : "Save announcement"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}
