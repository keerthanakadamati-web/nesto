import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { isAnnouncementVisibleSince, isOldAnnouncement } from "@/lib/accounting-date";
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
  return limit ? rows.slice(0, limit) : rows;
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
      {a.expires_on ? (
        <p className="mt-2 text-xs text-muted-foreground">Shown until {shortDate(a.expires_on)}</p>
      ) : null}
    </div>
  );
}
