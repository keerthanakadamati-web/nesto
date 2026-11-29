import { collection, doc, getDocs } from "firebase/firestore";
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
 * Reads from `societies/{societyId}/{name}` first; for legacy s1/s2/s3 transition before
 * migration completes, falls back to root `{name}` filtered by `belongsToSociety`.
 */
export async function loadSocietyDocs(
  name: string,
  societyId?: string | null,
): Promise<{ id: string; data: () => Record<string, unknown> }[]> {
  const db = getFirebaseFirestore();
  const id = typeof societyId === "string" ? societyId.trim() : "";
  if (id) {
    const scoped = await getDocs(collection(db, "societies", id, name));
    if (!scoped.empty) return scoped.docs;
  }
  const legacy = await getDocs(collection(db, name));
  if (!id || id === "s1") {
    return legacy.docs.filter((d) => belongsToSociety(d.data()["society_id"], id || null));
  }
  return legacy.docs.filter((d) => d.data()["society_id"] === id);
}
