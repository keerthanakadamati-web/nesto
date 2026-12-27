import { belongsToSociety } from "./society-scope";

export type CandidateFlatDoc = {
  path: string;
  id: string;
  data: Record<string, unknown>;
};

/**
 * Finds unlinked flats in the caller's society whose `owner_email` matches the caller's
 * verified Firebase Auth email. Never reassigns a flat already owned by another UID.
 */
export function findAutoLinkableFlats(params: {
  callerUserId: string;
  callerEmail: string;
  callerSocietyId: string;
  flats: CandidateFlatDoc[];
}): CandidateFlatDoc[] {
  const email = params.callerEmail.trim().toLowerCase();
  if (!email || !params.callerUserId || !params.callerSocietyId) return [];

  return params.flats.filter((docItem) => {
    const d = docItem.data;
    if (!belongsToSociety(d["society_id"], params.callerSocietyId)) return false;

    const existingOwner =
      typeof d["resident_user_id"] === "string" ? d["resident_user_id"].trim() : "";
    if (existingOwner) return false;

    const flatEmail =
      typeof d["owner_email"] === "string" ? d["owner_email"].trim().toLowerCase() : "";
    return Boolean(flatEmail) && flatEmail === email;
  });
}
