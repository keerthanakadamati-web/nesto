import { collection, doc, getDocs, getDocsFromServer, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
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

/**
 * Reads and merges `societies/{societyId}/{name}` with root `{name}` so partially
 * migrated societies (e.g. legacy `s1` docs plus new subcollection writes) never lose history.
 * Fails closed (returns []) when `societyId` is missing; legacy missing `society_id` belongs only to `s1`.
 */
export async function loadSocietyDocs(
  name: string,
  societyId?: string | null,
  options?: { fromServer?: boolean },
): Promise<{ id: string; data: () => Record<string, unknown> }[]> {
  const db = getFirebaseFirestore();
  const id = typeof societyId === "string" ? societyId.trim() : "";
  if (!id) return [];
  const fetchSnap = options?.fromServer
    ? (q: Parameters<typeof getDocs>[0]) => getDocsFromServer(q).catch(() => getDocs(q))
    : getDocs;
  const rootTarget = id === "s1" ? collection(db, name) : query(collection(db, name), where("society_id", "==", id));
  const [scopedRes, rootRes] = await Promise.all([
    fetchSnap(collection(db, "societies", id, name)).catch(() => null),
    fetchSnap(rootTarget).catch(() => null),
  ]);
  const byId = new Map<string, { id: string; data: () => Record<string, unknown> }>();
  for (const d of rootRes?.docs ?? []) {
    if (belongsToSociety(d.data()["society_id"], id)) {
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
