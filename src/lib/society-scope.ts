import type { Role } from "@/lib/permissions";

const ROLE_ORDER: Exclude<Role, null>[] = ["admin", "president", "secretary", "treasurer", "resident"];

/** Resolves a user's highest-privilege role from either `role` or `roles[]` on `user_roles`. */
export function extractRole(roleDoc: Record<string, unknown> | null | undefined): Exclude<Role, null> {
  if (!roleDoc) return "resident";
  const single = typeof roleDoc["role"] === "string" ? roleDoc["role"] : null;
  const list = Array.isArray(roleDoc["roles"])
    ? roleDoc["roles"].filter((r): r is string => typeof r === "string")
    : [];
  const all = single ? [single, ...list] : list;
  for (const candidate of ROLE_ORDER) {
    if (all.includes(candidate)) return candidate;
  }
  return "resident";
}

/** Returns true if a Firestore document belongs to the active society (missing society_id defaults to "s1"). */
export function belongsToSociety(
  docSocietyId: unknown,
  userSocietyId: string | null | undefined,
): boolean {
  if (!userSocietyId) return true;
  const docSid = typeof docSocietyId === "string" && docSocietyId.trim() ? docSocietyId.trim() : "s1";
  return docSid === userSocietyId;
}
