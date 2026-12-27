import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";

export type FlatDocLike = {
  id: string;
  data: () => Record<string, unknown>;
};

const attemptedSyncUsers = new Set<string>();

async function queryUserFlats(userId: string, societyId?: string | null) {
  const db = getFirebaseFirestore();
  const sid = typeof societyId === "string" ? societyId.trim() : "";

  const [rootOwner, rootTenant, subOwner, subTenant] = await Promise.all([
    getDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId))).catch(() => null),
    getDocs(query(collection(db, "flats"), where("tenant_user_id", "==", userId))).catch(() => null),
    sid
      ? getDocs(query(collection(db, "societies", sid, "flats"), where("resident_user_id", "==", userId))).catch(() => null)
      : Promise.resolve(null),
    sid
      ? getDocs(query(collection(db, "societies", sid, "flats"), where("tenant_user_id", "==", userId))).catch(() => null)
      : Promise.resolve(null),
  ]);

  const ownerMap = new Map<string, FlatDocLike>();
  for (const d of [...(rootOwner?.docs ?? []), ...(subOwner?.docs ?? [])]) {
    ownerMap.set(d.id, d);
  }
  const tenantMap = new Map<string, FlatDocLike>();
  for (const d of [...(rootTenant?.docs ?? []), ...(subTenant?.docs ?? [])]) {
    tenantMap.set(d.id, d);
  }

  return {
    ownerDocs: Array.from(ownerMap.values()),
    tenantDocs: Array.from(tenantMap.values()),
  };
}

/**
 * Loads owned (`resident_user_id`) and tenant (`tenant_user_id`) flats across both
 * root `flats` and `societies/{societyId}/flats`. When no owned flat is linked yet,
 * attempts one server-side verified-email auto-link (`syncMyFlatLinks`) per session.
 */
export async function loadUserMemberFlats(
  userId: string,
  societyId?: string | null,
): Promise<{ ownerDocs: FlatDocLike[]; tenantDocs: FlatDocLike[] }> {
  if (!userId) return { ownerDocs: [], tenantDocs: [] };
  const initial = await queryUserFlats(userId, societyId);
  if (initial.ownerDocs.length === 0 && !attemptedSyncUsers.has(userId)) {
    attemptedSyncUsers.add(userId);
    try {
      const { syncMyFlatLinks } = await import("@/lib/residents.functions");
      const res = await syncMyFlatLinks();
      if (res.linked > 0) {
        return await queryUserFlats(userId, societyId);
      }
    } catch {
      // Ignore sync errors so normal flat queries continue cleanly.
    }
  }
  return initial;
}
