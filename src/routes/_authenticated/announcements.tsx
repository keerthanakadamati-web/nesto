import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, RotateCcw, Square, Trash2, Upload, Volume2 } from "lucide-react";

import { addDoc, updateDoc } from "firebase/firestore";
import { AnnouncementCard, AUDIENCE_OPTIONS, CATEGORIES, isElectedMember, isOldAnnouncement, loadAnnouncements, type Announcement, type AnnouncementAudience } from "@/components/announcements-ui";
import { Field, Modal, Notice, PageHero, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import {
  deleteAnnouncementVoice,
  formatVoiceDuration,
  loadAnnouncementVoiceUrl,
  MAX_VOICE_DURATION_SEC,
  normalizeRecordedAudio,
  startUniversalVoiceCapture,
  uploadAnnouncementVoice,
  validateVoiceFile,
  type UniversalVoiceRecorder,
} from "@/lib/announcement-voice";
import { societyCol, societyDocRef } from "@/lib/society-db";
import { backupAndDelete } from "@/lib/recycle-bin";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { usePortalMode } from "@/lib/portal-mode";
import { triggerPush } from "@/lib/push-client";
import { canSubmitChanges, isCommittee } from "@/lib/permissions";
import { saveAdministrativeChange } from "@/lib/approval";
import { getSocietyEncryptionKeys } from "@/lib/crypto.functions";
import { encryptTextWithKey } from "@/lib/pii-crypto";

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

  // Voice message state (recorded/uploaded blob or kept existing Storage voice_path)
  const [recording, setRecording] = useState(false);
  const [processingAudio, setProcessingAudio] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [voiceError, setVoiceError] = useState("");
  const [pendingVoice, setPendingVoice] = useState<{
    blob: Blob;
    previewUrl: string;
    durationSec: number;
    fileName?: string;
  } | null>(null);
  const [keptVoicePath, setKeptVoicePath] = useState<string | null>(initial?.voice_path ?? null);
  const [keptVoiceUrl, setKeptVoiceUrl] = useState<string>("");
  const [keptDurationSec, setKeptDurationSec] = useState<number>(initial?.voice_duration_sec ?? 0);

  const recorderRef = useRef<UniversalVoiceRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (!keptVoicePath) {
      setKeptVoiceUrl("");
      return;
    }
    loadAnnouncementVoiceUrl(keptVoicePath)
      .then((u) => {
        if (active) setKeptVoiceUrl(u);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [keptVoicePath]);

  const stopRecordingTracks = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
      recorderRef.current = null;
      stopRecordingTracks();
    };
  }, [stopRecordingTracks]);

  useEffect(() => {
    const url = pendingVoice?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pendingVoice?.previewUrl]);

  async function finishRecording() {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    stopRecordingTracks();
    setRecording(false);
    setProcessingAudio(true);
    try {
      const result = await rec.stop(Math.max(1, elapsedRef.current));
      if (!result) {
        setVoiceError("No audio captured. Please try recording again.");
        return;
      }
      const previewUrl = URL.createObjectURL(result.blob);
      setPendingVoice({
        blob: result.blob,
        previewUrl,
        durationSec: result.durationSec,
        fileName: `voice-note.${result.ext}`,
      });
      setKeptVoicePath(null);
    } catch {
      setVoiceError("Could not process your recording. Please try again.");
    } finally {
      setProcessingAudio(false);
    }
  }

  async function startRecording() {
    setVoiceError("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Voice recording is not supported in this browser. You can upload an audio file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      recorderRef.current = startUniversalVoiceCapture(stream);
      elapsedRef.current = 0;
      setElapsedSec(0);
      setRecording(true);

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
        if (elapsedRef.current >= MAX_VOICE_DURATION_SEC) {
          void finishRecording();
        }
      }, 1000);
    } catch {
      stopRecordingTracks();
      setRecording(false);
      setVoiceError("Microphone access denied or unavailable. Allow mic access or upload an audio file.");
    }
  }

  function stopRecording() {
    void finishRecording();
  }

  async function pickAudioFile(file: File | undefined) {
    if (!file) return;
    setVoiceError("");
    const err = validateVoiceFile(file);
    if (err) {
      setVoiceError(err);
      return;
    }
    setProcessingAudio(true);
    try {
      const normalized = await normalizeRecordedAudio(file, 1, false);
      const previewUrl = URL.createObjectURL(normalized.blob);
      const probe = new Audio(previewUrl);
      probe.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          setPendingVoice((prev) =>
            prev && prev.previewUrl === previewUrl
              ? { ...prev, durationSec: Math.round(probe.duration) }
              : prev,
          );
        }
      });
      setPendingVoice({
        blob: normalized.blob,
        previewUrl,
        durationSec: normalized.durationSec,
        fileName: `voice-note.${normalized.ext}`,
      });
      setKeptVoicePath(null);
    } catch {
      setVoiceError("Could not read that audio file.");
    } finally {
      setProcessingAudio(false);
    }
  }

  function clearVoice() {
    setVoiceError("");
    setPendingVoice(null);
    setKeptVoicePath(null);
    setKeptDurationSec(0);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Please enter a title.");
    if (recording) return setError("Stop recording before saving the announcement.");
    setSaving(true);
    setError("");
    const resolvedSocietyId = sessionSocietyId ?? (userId ? (await fetchUserRole(userId)).societyId : null);
    let voicePath: string | null = keptVoicePath;
    let voiceDurationSec: number | null = keptVoicePath ? keptDurationSec || null : null;

    if (pendingVoice) {
      try {
        const uploaded = await uploadAnnouncementVoice(
          resolvedSocietyId,
          pendingVoice.blob,
          pendingVoice.durationSec,
          pendingVoice.fileName,
        );
        voicePath = uploaded.path;
        voiceDurationSec = uploaded.durationSec;
      } catch (uploadErr) {
        setSaving(false);
        return setError(
          uploadErr instanceof Error ? uploadErr.message : "Could not upload voice message. Please try again.",
        );
      }
    }

    const effectiveAudience = canTargetCommittee ? audience : "all";
    let storedDescription = description.trim();
    if (effectiveAudience === "committee" && storedDescription && resolvedSocietyId) {
      try {
        const { piiKey } = await getSocietyEncryptionKeys({ data: { societyId: resolvedSocietyId } });
        if (piiKey) {
          storedDescription = await encryptTextWithKey(storedDescription, piiKey);
        }
      } catch {
        // Fallback safely if key retrieval fails
      }
    }

    const row = {
      title: title.trim(),
      category,
      audience: effectiveAudience,
      description: storedDescription,
      event_date: date,
      event_time: time || null,
      location: location.trim() || null,
      expires_on: expires || null,
      published,
      voice_path: voicePath,
      voice_duration_sec: voiceDurationSec,
      updated_at: new Date().toISOString(),
    };
    const { error: err } = await saveAdministrativeChange(
      { module: "announcements", action: initial ? "update" : "create", key: initial?.id, values: row },
      async () => {
        let annId = initial?.id ?? "";
        if (initial) {
          await updateDoc(societyDocRef("announcements", initial.id, resolvedSocietyId), row);
          if (initial.voice_path && initial.voice_path !== voicePath) {
            void deleteAnnouncementVoice(initial.voice_path);
          }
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
            body: voicePath ? `Voice message: ${row.title}` : row.title,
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
              {audience === "committee" ? " (AES-256-GCM encrypted notice text)" : ""}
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
        <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#13234a]">
              <Volume2 className="size-4 text-sky-600" aria-hidden="true" />
              Voice message (optional)
            </span>
            <span className="text-xs text-muted-foreground">Up to {MAX_VOICE_DURATION_SEC}s</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.webm"
            className="hidden"
            onChange={(e) => void pickAudioFile(e.target.files?.[0])}
          />
          {recording ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-rose-700">
                <span className="size-2.5 animate-pulse rounded-full bg-rose-600" />
                Recording… {formatVoiceDuration(elapsedSec)} / {formatVoiceDuration(MAX_VOICE_DURATION_SEC)}
              </div>
              <Button type="button" size="sm" variant="destructive" onClick={stopRecording}>
                <Square className="size-3.5 fill-current" />
                Stop
              </Button>
            </div>
          ) : processingAudio ? (
            <p className="mt-3 text-xs font-medium text-slate-600">Preparing voice message for all phones…</p>
          ) : pendingVoice || keptVoicePath ? (
            <div className="mt-3 space-y-2.5">
              {(pendingVoice?.previewUrl || keptVoiceUrl) ? (
                <audio
                  controls
                  playsInline
                  src={pendingVoice?.previewUrl || keptVoiceUrl}
                  className="h-10 w-full"
                />
              ) : (
                <p className="text-xs text-muted-foreground">Loading existing voice note…</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">
                  Duration: {formatVoiceDuration(pendingVoice ? pendingVoice.durationSec : keptDurationSec)}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void startRecording()}>
                    <RotateCcw className="size-3.5" />
                    Re-record
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={clearVoice}>
                    <Trash2 className="size-3.5" />
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void startRecording()}>
                <Mic className="size-4 text-rose-600" />
                Record voice note
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                <Upload className="size-4 text-sky-700" />
                Upload audio
              </Button>
            </div>
          )}
          {voiceError ? <p className="mt-2 text-xs font-medium text-destructive">{voiceError}</p> : null}
        </div>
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
        <PrimaryButton type="submit" disabled={saving || recording || processingAudio} className="w-full">
          {saving ? "Saving…" : recording ? "Stop recording to save" : processingAudio ? "Preparing audio…" : "Save announcement"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}
