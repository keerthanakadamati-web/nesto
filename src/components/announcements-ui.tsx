import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { shortDate } from "@/lib/format";
import { belongsToSociety } from "@/lib/society-scope";

export const CATEGORIES = [
  "Meetings",
  "Maintenance & Repairs",
  "Important Notices",
  "Events",
  "Urgent Notices",
] as const;

export type AnnouncementAudience = "all" | "committee";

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
  includeCommittee = true,
) {
  const db = getFirebaseFirestore();
  const q = onlyPublished
    ? query(collection(db, "announcements"), where("published", "==", true))
    : collection(db, "announcements");
  const snap = await getDocs(q);
  const rows = snap.docs
    .filter((d) => {
      const data = d.data();
      if (!belongsToSociety(data["society_id"], societyId)) return false;
      if (!includeCommittee && data["audience"] === "committee") return false;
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
  const committeeOnly = a.audience === "committee";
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
        {committeeOnly ? (
          <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground ring-1 ring-primary/20">
            Committee Only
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
