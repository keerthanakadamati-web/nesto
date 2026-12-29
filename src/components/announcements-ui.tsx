import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play, Volume2 } from "lucide-react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { isAnnouncementVisibleSince, isOldAnnouncement } from "@/lib/accounting-date";
import { formatVoiceDuration, loadAnnouncementVoiceUrl } from "@/lib/announcement-voice";
import { getSocietyEncryptionKeys } from "@/lib/crypto.functions";
import { decryptTextWithKey, isEncryptedPayload } from "@/lib/pii-crypto";
import { shortDate } from "@/lib/format";
import { loadSocietyDocs } from "@/lib/society-db";
export { isAnnouncementVisibleSince, isOldAnnouncement };

export const CATEGORIES = [
  "Meetings",
  "Maintenance & Repairs",
  "Important Notices",
  "Events",
  "Urgent Notices",
] as const;

export type AnnouncementAudience = "all" | "owners" | "elected" | "committee";

export const AUDIENCE_OPTIONS: readonly {
  value: AnnouncementAudience;
  label: string;
  badge: string;
  hint: string;
}[] = [
  {
    value: "all",
    label: "All Users (Committee + Elected + Owners + Tenants)",
    badge: "All Users",
    hint: "Visible to everyone in the society including tenants.",
  },
  {
    value: "owners",
    label: "Committee + Elected Members + Owners",
    badge: "Owners & Committee",
    hint: "Visible to Committee, Elected Members, and Flat Owners (hidden from Tenants).",
  },
  {
    value: "elected",
    label: "Committee + Elected Members",
    badge: "Committee + Elected",
    hint: "Visible to Committee and Elected Managing Committee owners only.",
  },
  {
    value: "committee",
    label: "Committee Only",
    badge: "Committee Only",
    hint: "Visible only to President, Secretary, and Treasurer.",
  },
];

export type AnnouncementViewer = {
  isCommittee: boolean;
  isElected?: boolean;
  isTenantView?: boolean;
  sinceDate?: string | null;
};

export function canViewerSeeAnnouncement(audience: unknown, viewer: AnnouncementViewer): boolean {
  const aud: AnnouncementAudience =
    audience === "owners" || audience === "elected" || audience === "committee" ? audience : "all";
  if (viewer.isCommittee) return true;
  if (viewer.isTenantView) return aud === "all";
  if (viewer.isElected) return aud === "all" || aud === "owners" || aud === "elected";
  return aud === "all" || aud === "owners";
}

export async function isElectedMember(
  userId: string | null | undefined,
  societyId: string | null | undefined,
): Promise<boolean> {
  if (!userId || !societyId) return false;
  try {
    const db = getFirebaseFirestore();
    const [flatsSnap, boardSnap] = await Promise.all([
      getDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId))),
      getDoc(doc(db, "society_board", societyId)),
    ]);
    if (!boardSnap.exists() || flatsSnap.empty) return false;
    const myFlatIds = new Set(flatsSnap.docs.map((d) => d.id));
    const members = Array.isArray(boardSnap.data()["members"]) ? boardSnap.data()["members"] : [];
    return members.some((m: unknown) => {
      if (!m || typeof m !== "object") return false;
      const flatId = (m as Record<string, unknown>)["flat_id"];
      return typeof flatId === "string" && myFlatIds.has(flatId);
    });
  } catch {
    return false;
  }
}

export type Announcement = {
  id: string;
  title: string;
  category: string;
  description: string;
  event_date: string;
  event_time: string | null;
  location: string | null;
  expires_on: string | null;
  published: boolean;
  audience: AnnouncementAudience;
  voice_path?: string | null;
  voice_duration_sec?: number | null;
  created_at: string;
};

/** Newest first. RLS limits residents to published, not-expired rows. */
export async function loadAnnouncements(
  onlyPublished: boolean,
  limit?: number,
  societyId?: string | null,
  viewerOrIncludeCommittee: boolean | AnnouncementViewer = true,
) {
  const docs = await loadSocietyDocs("announcements", societyId);
  const viewer: AnnouncementViewer =
    typeof viewerOrIncludeCommittee === "boolean"
      ? { isCommittee: viewerOrIncludeCommittee }
      : viewerOrIncludeCommittee;
  const rows = docs
    .filter((d) => {
      const data = d.data();
      if (onlyPublished && !data["published"]) return false;
      if (!canViewerSeeAnnouncement(data["audience"], viewer)) return false;
      if (!viewer.isCommittee && !isAnnouncementVisibleSince(data, viewer.sinceDate)) return false;
      return true;
    })
    .map((d) => ({ id: d.id, ...d.data() }) as unknown as Announcement)
    .sort((a, b) => {
      const byEvent = String(b.event_date ?? "").localeCompare(String(a.event_date ?? ""));
      return byEvent !== 0 ? byEvent : String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
    });
  const finalRows = limit ? rows.slice(0, limit) : rows;
  if (viewer.isCommittee && finalRows.some((r) => isEncryptedPayload(r.description))) {
    try {
      const { piiKey } = await getSocietyEncryptionKeys({ data: { ...(societyId ? { societyId } : {}) } });
      if (piiKey) {
        for (const r of finalRows) {
          if (isEncryptedPayload(r.description)) {
            r.description = await decryptTextWithKey(r.description, piiKey).catch(() => r.description);
          }
        }
      }
    } catch {
      // Keep ciphertext fallback if key endpoint is temporarily unavailable
    }
  }
  return finalRows;
}

export function AnnouncementCard({ a }: { a: Announcement }) {
  const urgent = a.category === "Urgent Notices";
  const audienceOpt = a.audience && a.audience !== "all"
    ? AUDIENCE_OPTIONS.find((o) => o.value === a.audience)
    : undefined;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={
            urgent
              ? "rounded-full bg-destructive/10 px-3 py-1 text-xs font-semibold text-destructive"
              : "rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary"
          }
        >
          {a.category}
        </span>
        {audienceOpt ? (
          <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground ring-1 ring-primary/20">
            {audienceOpt.badge}
          </span>
        ) : null}
        {!a.published ? (
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">Draft</span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-lg font-semibold tracking-tight">{a.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {shortDate(a.event_date)}
        {a.event_time ? ` · ${a.event_time.slice(0, 5)}` : ""}
        {a.location ? ` · ${a.location}` : ""}
      </p>
      {a.description ? <p className="mt-2 whitespace-pre-line text-sm">{a.description}</p> : null}
      {a.voice_path ? (
        <AnnouncementVoicePlayer voicePath={a.voice_path} initialDurationSec={a.voice_duration_sec} />
      ) : null}
      {a.expires_on ? (
        <p className="mt-2 text-xs text-muted-foreground">Shown until {shortDate(a.expires_on)}</p>
      ) : null}
    </div>
  );
}

const VOICE_PLAY_EVENT = "sadan-announcement-voice-play";

function AnnouncementVoicePlayer({
  voicePath,
  initialDurationSec,
}: {
  voicePath: string;
  initialDurationSec?: number | null | undefined;
}) {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string>("");
  const [loadError, setLoadError] = useState<string>("");
  const [playError, setPlayError] = useState<string>("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(
    typeof initialDurationSec === "number" && initialDurationSec > 0 ? initialDurationSec : 0,
  );

  useEffect(() => {
    let active = true;
    setUrl("");
    setLoadError("");
    setPlayError("");
    loadAnnouncementVoiceUrl(voicePath)
      .then((resolved) => {
        if (active) setUrl(resolved);
      })
      .catch(() => {
        if (active) setLoadError("Voice note could not be loaded.");
      });
    return () => {
      active = false;
    };
  }, [voicePath]);

  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
      }
    };
    window.addEventListener(VOICE_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(VOICE_PLAY_EVENT, onOtherPlay);
  }, [playerId]);

  async function togglePlay() {
    const audio = audioRef.current;
    if (!audio || !url) return;
    if (!audio.paused) {
      audio.pause();
      setPlaying(false);
      return;
    }
    setPlayError("");
    window.dispatchEvent(new CustomEvent(VOICE_PLAY_EVENT, { detail: playerId }));
    try {
      if (audio.error) {
        audio.load();
      }
      await audio.play();
      setPlaying(true);
    } catch {
      setPlayError("Tap 'Open audio' to listen on this device.");
    }
  }

  const totalSec = duration > 0 ? duration : 0;
  const pct = totalSec > 0 ? Math.min(100, Math.round((currentTime / totalSec) * 100)) : 0;

  return (
    <div className="mt-3 rounded-2xl border border-sky-200/80 bg-sky-50/70 px-3 py-2.5">
      {url ? (
        <audio
          key={url}
          ref={audioRef}
          src={url}
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onPause={() => setPlaying(false)}
          onError={() => {
            setPlaying(false);
            setPlayError("Inline playback unsupported for this older recording. Tap 'Open audio'.");
          }}
        />
      ) : null}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={!url || Boolean(loadError)}
          aria-label={playing ? "Pause voice message" : "Play voice message"}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#13234a] text-white shadow-sm transition hover:bg-[#193168] disabled:opacity-50"
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-[#13234a]">
              <Volume2 className="size-3.5 text-sky-700" aria-hidden="true" />
              Committee voice message
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-600">
              {playing || currentTime > 0
                ? `${formatVoiceDuration(currentTime)} / ${formatVoiceDuration(totalSec)}`
                : url
                  ? formatVoiceDuration(totalSec)
                  : loadError
                    ? "Unavailable"
                    : "Loading…"}
            </span>
          </div>
          {loadError ? (
            <p className="mt-1 text-xs text-destructive">{loadError}</p>
          ) : (
            <>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={totalSec || 1}
                  step={0.1}
                  value={Math.min(currentTime, totalSec || 1)}
                  disabled={!url || totalSec <= 0}
                  aria-label="Seek voice message"
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setCurrentTime(next);
                    if (audioRef.current) audioRef.current.currentTime = next;
                  }}
                  style={{
                    background: `linear-gradient(to right, #13234a ${pct}%, #cbd5e1 ${pct}%)`,
                  }}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-[#13234a]"
                />
              </div>
              {playError && url ? (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-destructive">{playError}</span>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#13234a] underline"
                  >
                    Open audio
                  </a>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
