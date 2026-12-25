import { createFileRoute, useRouter } from "@tanstack/react-router";
import { queryOptions } from "@tanstack/react-query";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole } from "@/lib/session";
import { isCommittee } from "@/lib/permissions";
import { backfillLegacyS1Doc } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";
import { ComplaintsPage } from "@/components/complaints-page";
import type { ChangeProposalRow, ComplaintEventRow, ComplaintNotificationRow, ComplaintRow } from "@/lib/db-types";

type EventRow = ComplaintEventRow;
type ProposalRow = ChangeProposalRow;
type NotifRow = ComplaintNotificationRow;
type PhotoItem = { complaintId: string; url: string; name: string; kind: "issue" | "resolution" };

async function fetchComplaintsData() {
  const user = await getFirebaseUser();
  if (!user) {
    return {
      allowed: false,
      committee: false,
      complaints: [] as ComplaintRow[],
      events: [] as EventRow[],
      proposals: [] as ProposalRow[],
      flats: [] as { id: string; flat_number: string }[],
      flatNames: {} as Record<string, string>,
      people: {} as Record<string, string>,
      notifications: [] as NotifRow[],
      photos: [] as PhotoItem[],
    };
  }
  const { role, societyId } = await fetchUserRole(user.uid);
  const committee = isCommittee(role);
  if (!societyId) {
    return {
      role,
      userId: user.uid,
      committee,
      complaints: [] as ComplaintRow[],
      events: [] as EventRow[],
      proposals: [] as ProposalRow[],
      flats: [] as { id: string; flat_number: string }[],
      flatNames: {} as Record<string, string>,
      people: {} as Record<string, string>,
      notifications: [] as NotifRow[],
      photos: [] as PhotoItem[],
    };
  }
  const db = getFirebaseFirestore();
  const isAdmin = societyId === "s1" && role === "admin";
  const scopedRef = (name: string) =>
    isAdmin ? collection(db, name) : query(collection(db, name), where("society_id", "==", societyId));
  const [cSnap, cSubSnap, eSnap, eSubSnap, fSnap, fSubSnap, pSnap, nSnap, profSnap] = await Promise.all([
    getDocs(scopedRef("complaints")).catch(() => null),
    getDocs(collection(db, "societies", societyId, "complaints")).catch(() => null),
    getDocs(scopedRef("complaint_events")).catch(() => null),
    getDocs(collection(db, "societies", societyId, "complaint_events")).catch(() => null),
    getDocs(scopedRef("flats")).catch(() => null),
    getDocs(collection(db, "societies", societyId, "flats")).catch(() => null),
    committee ? getDocs(scopedRef("change_proposals")).catch(() => null) : Promise.resolve(null),
    getDocs(query(collection(db, "complaint_notifications"), where("user_id", "==", user.uid))).catch(() => null),
    getDocs(collection(db, "profiles")).catch(() => null),
  ]);

  const flatDocsMap = new Map<string, { id: string; data: Record<string, unknown> }>();
  for (const d of fSnap?.docs ?? []) {
    const data = d.data();
    if (belongsToSociety(data["society_id"], societyId)) {
      if (isAdmin) backfillLegacyS1Doc(d.ref, data);
      flatDocsMap.set(d.id, { id: d.id, data });
    }
  }
  for (const d of fSubSnap?.docs ?? []) {
    const data = d.data();
    if (data["society_id"] === undefined || data["society_id"] === null || data["society_id"] === "" || belongsToSociety(data["society_id"], societyId)) {
      flatDocsMap.set(d.id, { id: d.id, data });
    }
  }

  const flatSocietyById: Record<string, unknown> = {};
  for (const [id, item] of flatDocsMap) {
    flatSocietyById[id] = item.data["society_id"];
  }

  const complaintsMap = new Map<string, ComplaintRow>();
  for (const d of cSnap?.docs ?? []) {
    const data = d.data();
    const candidateSoc = data["society_id"] ?? flatSocietyById[String(data["flat_id"] ?? "")];
    if (belongsToSociety(candidateSoc, societyId)) {
      if (isAdmin) backfillLegacyS1Doc(d.ref, data);
      complaintsMap.set(d.id, { id: d.id, ...data } as unknown as ComplaintRow);
    }
  }
  for (const d of cSubSnap?.docs ?? []) {
    const data = d.data();
    const candidateSoc = data["society_id"] ?? flatSocietyById[String(data["flat_id"] ?? "")];
    if (candidateSoc === undefined || candidateSoc === null || candidateSoc === "" || belongsToSociety(candidateSoc, societyId)) {
      complaintsMap.set(d.id, { id: d.id, ...data } as unknown as ComplaintRow);
    }
  }
  const complaints = Array.from(complaintsMap.values()).sort((a, b) =>
    String(b.submitted_at ?? "").localeCompare(String(a.submitted_at ?? "")),
  );

  const eventsMap = new Map<string, EventRow>();
  for (const d of eSnap?.docs ?? []) {
    const data = d.data();
    if (belongsToSociety(data["society_id"], societyId)) {
      if (isAdmin) backfillLegacyS1Doc(d.ref, data);
      eventsMap.set(d.id, { id: d.id, ...data } as unknown as EventRow);
    }
  }
  for (const d of eSubSnap?.docs ?? []) {
    const data = d.data();
    if (data["society_id"] === undefined || data["society_id"] === null || data["society_id"] === "" || belongsToSociety(data["society_id"], societyId)) {
      eventsMap.set(d.id, { id: d.id, ...data } as unknown as EventRow);
    }
  }
  const events = Array.from(eventsMap.values()).sort((a, b) =>
    String(a.occurred_at ?? "").localeCompare(String(b.occurred_at ?? "")),
  );
  const societyFlats = Array.from(flatDocsMap.values())
    .map((item) => ({
      id: item.id,
      flat_number: String(item.data["flat_number"] ?? ""),
      resident_name: String(item.data["resident_name"] ?? ""),
      resident_user_id: item.data["resident_user_id"],
    }))
    .sort((a, b) => a.flat_number.localeCompare(b.flat_number));
  const flats = committee ? societyFlats : societyFlats.filter((f) => f.resident_user_id === user.uid);
  const proposals = (pSnap?.docs ?? [])
    .filter((d) => {
      const data = d.data();
      if (data["module"] !== "complaints" || !belongsToSociety(data["society_id"], societyId)) return false;
      if (isAdmin) backfillLegacyS1Doc(d.ref, data);
      return true;
    })
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        record_key: String(data["target_key"] ?? data["record_key"] ?? ""),
      } as unknown as ProposalRow;
    })
    .sort((a, b) => String(b.submitted_at ?? "").localeCompare(String(a.submitted_at ?? "")));
  const notifications = (nSnap?.docs ?? [])
    .map((d) => ({ id: d.id, ...d.data() }) as unknown as NotifRow)
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

  const flatNames: Record<string, string> = {};
  societyFlats.forEach((f) => { flatNames[f.id] = f.flat_number; });
  const people: Record<string, string> = {};
  profSnap?.docs.forEach((d) => {
    const fn = d.data()["full_name"];
    if (typeof fn === "string" && fn.trim()) people[d.id] = fn.trim();
  });

  const photos: PhotoItem[] = [];
  try {
    const { getDownloadURL, getStorage, listAll, ref } = await import("firebase/storage");
    const storage = getStorage();
    const jobs = complaints.flatMap((complaint) =>
      (
        [
          ["issue", `${complaint.id}/${complaint.owner_id}`],
          ["resolution", `${complaint.id}/resolution`],
        ] as const
      ).map(async ([kind, prefix]) => {
        try {
          const listed = await listAll(ref(storage, `complaint-photos/${prefix}`));
          const urls = await Promise.all(
            listed.items.map(async (item) => ({
              complaintId: complaint.id,
              name: item.name,
              url: await getDownloadURL(item),
              kind,
            })),
          );
          photos.push(...urls);
        } catch {
          // Folder may not exist when no photos were attached.
        }
      }),
    );
    await Promise.all(jobs);
  } catch {
    // Storage not configured or empty.
  }

  return {
    allowed: true,
    committee,
    complaints,
    events,
    proposals,
    flats: flats.map(({ id, flat_number }) => ({ id, flat_number })),
    flatNames,
    people,
    notifications,
    photos,
  };
}

export const complaintQueryOptions = (societyId?: string | null) =>
  queryOptions({
    queryKey: ["complaints", societyId ?? "none"],
    queryFn: fetchComplaintsData,
    staleTime: 0,
  });

export const complaintOptions = complaintQueryOptions(null);

export const Route = createFileRoute("/_authenticated/complaints")({
  head: () => ({ meta: [
    { title: "Complaints — SadanCloud" }, { name: "description", content: "Private apartment complaints, committee responses and resolution history." },
    { property: "og:title", content: "Complaints — SadanCloud" }, { property: "og:description", content: "Track your apartment complaints and committee updates securely." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: async ({ context }) => {
    const user = await getFirebaseUser();
    const societyId = user ? (await fetchUserRole(user.uid)).societyId : null;
    return context.queryClient.ensureQueryData(complaintQueryOptions(societyId));
  },
  errorComponent: ({ reset }) => {
    const router = useRouter();
    return (
      <main className="p-10 space-y-3">
        <p className="text-muted-foreground">Could not load complaints. Please check your connection and try again.</p>
        <button
          className="rounded-md border border-sidebar-border bg-sidebar-accent px-4 py-2 text-sidebar-accent-foreground hover:bg-accent"
          onClick={() => { router.invalidate(); reset(); }}
        >
          Try again
        </button>
      </main>
    );
  },
  component: ComplaintsPage,
});