import {
  adminFsListCollection,
  adminFsPatchDoc,
  adminFsQueryEqual,
} from "@/integrations/firebase/admin-rest.server";
import { findAutoLinkableFlats, type CandidateFlatDoc } from "@/lib/flat-link";

/**
 * Links any unlinked flats (`!resident_user_id`) in `societyId` whose `owner_email`
 * matches `verifiedEmail` onto `userId`. Checks both root `flats` and `societies/{societyId}/flats`.
 */
export async function linkUnlinkedFlatsForUser(params: {
  userId: string;
  verifiedEmail: string;
  societyId: string;
}): Promise<string[]> {
  const email = params.verifiedEmail.trim().toLowerCase();
  const societyId = params.societyId.trim();
  if (!params.userId || !email || !societyId) return [];

  const [rootFlats, subFlats] = await Promise.all([
    adminFsQueryEqual("flats", "society_id", societyId).catch(() => []),
    adminFsListCollection(`societies/${societyId}/flats`).catch(() => []),
  ]);

  const candidates: CandidateFlatDoc[] = [
    ...rootFlats.map((d) => ({
      path: `flats/${String(d["id"] ?? "")}`,
      id: String(d["id"] ?? ""),
      data: d,
    })),
    ...subFlats.map((d) => ({
      path: `societies/${societyId}/flats/${String(d["id"] ?? "")}`,
      id: String(d["id"] ?? ""),
      data: { society_id: societyId, ...d },
    })),
  ].filter((c) => c.id.length > 0);

  const matches = findAutoLinkableFlats({
    callerUserId: params.userId,
    callerEmail: email,
    callerSocietyId: societyId,
    flats: candidates,
  });
  if (matches.length === 0) return [];

  const now = new Date().toISOString();
  await Promise.all(
    matches.map((m) =>
      adminFsPatchDoc(m.path, {
        resident_user_id: params.userId,
        owner_email: email,
        updated_at: now,
      }),
    ),
  );
  return matches.map((m) => m.id);
}
