import { collection, doc, getDocs, getDocsFromServer, query, updateDoc, where, type DocumentData, type DocumentReference, type Query } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";

/** Pure path segments for society-scoped Firestore collections and documents. */
export function societyCollectionPath(societyId: string | null | undefined, name: string): string[] {
  const id = typeof societyId === "string" ? societyId.trim() : "";
  return id ? ["societies", id, name] : [name];
}

export function societySettingsDocPath(societyId?: string | null): string[] {
  const id = typeof societyId === "string" ? societyId.trim() : "";
  return id ? ["societies", id, "settings", "current"] : ["society_settings", "current"];
}

export function societyRateDocPath(effectiveMonth: string, societyId?: string | null): string[] {
  const ym = effectiveMonth.slice(0, 7);
  const id = typeof societyId === "string" ? societyId.trim() : "";
  return id ? ["societies", id, "maintenance_rates", ym] : ["maintenance_rates", ym];
}

export function societyFundYearDocPath(fy: number | string, societyId?: string | null): string[] {
  const year = String(fy);
  const id = typeof societyId === "string" ? societyId.trim() : "";
  return id ? ["societies", id, "fund_years", year] : ["fund_years", year];
}

export function societyCol(name: string, societyId?: string | null) {
  const db = getFirebaseFirestore();
  const segments = societyCollectionPath(societyId, name);
  return segments.length === 3
    ? collection(db, segments[0]!, segments[1]!, segments[2]!)
    : collection(db, segments[0]!);
}

export function societySettingsRef(societyId?: string | null) {
  const db = getFirebaseFirestore();
  const segments = societySettingsDocPath(societyId);
  return segments.length === 4
    ? doc(db, segments[0]!, segments[1]!, segments[2]!, segments[3]!)
    : doc(db, segments[0]!, segments[1]!);
}

export function societyRateRef(effectiveMonth: string, societyId?: string | null) {
  const db = getFirebaseFirestore();
  const segments = societyRateDocPath(effectiveMonth, societyId);
  return segments.length === 4
    ? doc(db, segments[0]!, segments[1]!, segments[2]!, segments[3]!)
    : doc(db, segments[0]!, segments[1]!);
}

export function societyFundYearRef(fy: number | string, societyId?: string | null) {
  const db = getFirebaseFirestore();
  const segments = societyFundYearDocPath(fy, societyId);
  return segments.length === 4
    ? doc(db, segments[0]!, segments[1]!, segments[2]!, segments[3]!)
    : doc(db, segments[0]!, segments[1]!);
}

export function societyDocRef(name: string, docId: string, societyId?: string | null) {
  const db = getFirebaseFirestore();
  const id = typeof societyId === "string" ? societyId.trim() : "";
  return id ? doc(db, "societies", id, name, docId) : doc(db, name, docId);
}

/**
 * Builds a society-scoped Firestore query against a root collection using
 * `where("society_id", "==", societyId)` so isolation is enforced server-side
 * by Firestore Security Rules and cross-society documents are never transmitted.
 */
export function societyQuery(name: string, societyId: string) {
  const id = societyId.trim();
  if (!id) throw new Error(`Missing societyId when querying ${name}`);
  return query(collection(getFirebaseFirestore(), name), where("society_id", "==", id));
}

const backfilledS1Refs = new Set<string>();

/** Returns true only when the active signed-in caller has platform `admin` role. */
export async function callerIsAdmin(): Promise<boolean> {
  const user = await getFirebaseUser().catch(() => null);
  if (!user) return false;
  const info = await fetchUserRole(user.uid).catch(() => null);
  return info?.role === "admin";
}

/** Stamps `society_id: "s1"` once per session on legacy root `s1` docs missing `society_id` when an Admin reads them. */
export function backfillLegacyS1Doc(ref: DocumentReference | undefined, data: Record<string, unknown>) {
  if (!ref) return;
  const raw = data["society_id"];
  if (typeof raw === "string" && raw.trim()) return;
  if (backfilledS1Refs.has(ref.path)) return;
  backfilledS1Refs.add(ref.path);
  void updateDoc(ref, { society_id: "s1" }).catch(() => {
    backfilledS1Refs.delete(ref.path);
  });
}

/**
 * Reads and merges `societies/{societyId}/{name}` with root `{name}` so partially
 * migrated societies (e.g. legacy `s1` docs plus new subcollection writes) never lose history.
 * Only platform `admin` runs unfiltered root queries (allowed by Firestore rules); all other
 * users query strictly with `where("society_id", "==", societyId)`.
 */
export async function loadSocietyDocs(
  name: string,
  societyId?: string | null,
  options?: { fromServer?: boolean },
): Promise<{ id: string; data: () => Record<string, unknown> }[]> {
  const db = getFirebaseFirestore();
  const id = typeof societyId === "string" ? societyId.trim() : "";
  if (!id) return [];
  const fetchSnap = (q: Query<DocumentData>) =>
    options?.fromServer ? getDocsFromServer(q).catch(() => getDocs(q)) : getDocs(q);
  const isAdmin = id === "s1" ? await callerIsAdmin() : false;
  const rootTarget = isAdmin ? collection(db, name) : query(collection(db, name), where("society_id", "==", id));
  const [scopedRes, rootRes] = await Promise.all([
    fetchSnap(collection(db, "societies", id, name)).catch(() => null),
    fetchSnap(rootTarget).catch(() => null),
  ]);
  const byId = new Map<string, { id: string; data: () => Record<string, unknown> }>();
  for (const d of rootRes?.docs ?? []) {
    const data = d.data();
    if (belongsToSociety(data["society_id"], id)) {
      if (isAdmin && id === "s1") backfillLegacyS1Doc(d.ref, data);
      byId.set(d.id, d);
    }
  }
  for (const d of scopedRes?.docs ?? []) {
    const docSoc = d.data()["society_id"];
    if (docSoc === undefined || docSoc === null || docSoc === "" || belongsToSociety(docSoc, id)) {
      byId.set(d.id, d);
    }
  }
  return Array.from(byId.values());
}

const LEGACY_S1_COLLECTIONS = [
  "financial_reports",
  "complaints",
  "complaint_events",
  "society_polls",
  "society_poll_options",
  "society_poll_votes",
  "society_files",
  "legal_documents",
  "announcements",
  "society_directory",
  "society_equipment",
  "equipment_service_logs",
  "flats",
  "payments",
  "expenses",
  "maintenance_bills",
  "maintenance_rates",
  "fund_years",
  "recurring_expenses",
  "recurring_entries",
  "change_proposals",
  "change_audit",
] as const;

export type LegacyS1CollectionStat = {
  collection: string;
  rootS1: number;
  scopedS1: number;
  taggedNow: number;
  error?: string;
};

/** Admin helper: inspects all legacy `s1` collections and stamps missing `society_id: "s1"` onto root docs. */
export async function syncLegacyS1Collections(): Promise<LegacyS1CollectionStat[]> {
  if (!(await callerIsAdmin())) {
    throw new Error("Admin access required to inspect and sync legacy s1 collections.");
  }
  const db = getFirebaseFirestore();
  return Promise.all(
    LEGACY_S1_COLLECTIONS.map(async (col): Promise<LegacyS1CollectionStat> => {
      try {
        const [rootSnap, scopedSnap] = await Promise.all([
          getDocsFromServer(collection(db, col)).catch(() => getDocs(collection(db, col))),
          getDocsFromServer(collection(db, "societies", "s1", col)).catch(() =>
            getDocs(collection(db, "societies", "s1", col)),
          ),
        ]);
        let rootS1 = 0;
        let taggedNow = 0;
        for (const d of rootSnap.docs) {
          const data = d.data();
          if (!belongsToSociety(data["society_id"], "s1")) continue;
          rootS1 += 1;
          const raw = data["society_id"];
          if (typeof raw !== "string" || !raw.trim()) {
            await updateDoc(d.ref, { society_id: "s1" });
            backfilledS1Refs.add(d.ref.path);
            taggedNow += 1;
          }
        }
        return {
          collection: col,
          rootS1,
          scopedS1: scopedSnap.size,
          taggedNow,
        };
      } catch (err) {
        return {
          collection: col,
          rootS1: 0,
          scopedS1: 0,
          taggedNow: 0,
          error: err instanceof Error ? err.message : "Read failed",
        };
      }
    }),
  );
}
