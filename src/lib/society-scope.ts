import type { Role } from "@/lib/permissions";
import { safeLocalGet, safeLocalRemove, safeLocalSet } from "@/lib/safe-storage";

const PINNED_SOCIETY_KEY = "sadan:pinned-society";

export type PinnedSociety = {
  id: string;
  slug: string;
  name: string;
};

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

/** Returns true if a Firestore document belongs to the active society (fails closed when userSocietyId is missing; legacy missing society_id defaults to "s1"). */
export function belongsToSociety(
  docSocietyId: unknown,
  userSocietyId: string | null | undefined,
): boolean {
  const targetSid = typeof userSocietyId === "string" ? userSocietyId.trim() : "";
  if (!targetSid) return false;
  const docSid = typeof docSocietyId === "string" && docSocietyId.trim() ? docSocietyId.trim() : "s1";
  return docSid === targetSid;
}

/** Enforces dedicated society URL logins and restricts root `/auth` to platform admins. */
export function validateSocietyLogin(opts: {
  role: Role;
  userSocietyId: string | null | undefined;
  targetSocietyId: string | null | undefined;
  targetSocietyName?: string | null;
  userSocietyName?: string | null;
  userSocietySlug?: string | null;
  userSocietyCode?: string | null;
  origin?: string | null;
}): { allowed: true } | { allowed: false; message: string; redirectUrl: string | null } {
  if (opts.role === "admin") return { allowed: true };
  const baseOrigin = (opts.origin?.trim() || "https://sadan.cloud").replace(/\/+$/, "");
  const ownSlug = opts.userSocietySlug?.trim() || null;
  const ownUrl = ownSlug ? `${baseOrigin}/${ownSlug}` : null;
  const ownCode = opts.userSocietyCode?.trim().toUpperCase() || opts.userSocietyId?.toUpperCase() || null;
  const ownLabel = opts.userSocietyName?.trim()
    ? `${opts.userSocietyName.trim()}${ownCode ? ` (${ownCode})` : ""}`
    : ownCode;

  if (!opts.targetSocietyId) {
    return {
      allowed: false,
      redirectUrl: ownUrl,
      message: `${baseOrigin} is for SadanCloud administrators only.${ownLabel ? ` Your account belongs to ${ownLabel}.` : ""} Please sign in using your society URL only${ownUrl ? `: ${ownUrl}` : "."}`,
    };
  }

  if (opts.userSocietyId === opts.targetSocietyId) return { allowed: true };
  const targetLabel = opts.targetSocietyName?.trim() || opts.targetSocietyId;
  const prefix = ownLabel
    ? `This account belongs to ${ownLabel}, not ${targetLabel}.`
    : `This account does not belong to ${targetLabel}.`;
  return {
    allowed: false,
    redirectUrl: ownUrl,
    message: `${prefix} Please login with your society URL only${ownUrl ? `: ${ownUrl}` : "."}`,
  };
}

export type ApartmentChoice = {
  id: string;
  slug: string;
  name: string;
  city?: string | null;
  status?: string | null;
};

/** Searches active apartments on `/auth` strictly by typed apartment name or slug without listing all apartments. */
export function filterApartmentChoices(apartments: ApartmentChoice[], search: string): ApartmentChoice[] {
  const q = search.trim().toLowerCase().replace(/\s+/g, " ");
  if (q.length < 2) return [];
  const qCompact = q.replace(/[^a-z0-9]/g, "");
  if (qCompact.length < 2) return [];

  const tokens = q.split(" ").filter(Boolean);
  const active = apartments.filter(
    (a) => a.slug.trim().length > 0 && a.status !== "inactive" && a.status !== "archived",
  );
  const sorted = [...active].sort((a, b) => a.name.localeCompare(b.name));

  const exact = sorted.filter((a) => {
    const nameNorm = a.name.trim().toLowerCase().replace(/\s+/g, " ");
    const slugNorm = a.slug.trim().toLowerCase();
    const nameCompact = nameNorm.replace(/[^a-z0-9]/g, "");
    const slugCompact = slugNorm.replace(/[^a-z0-9]/g, "");
    return nameNorm === q || slugNorm === q || nameCompact === qCompact || slugCompact === qCompact;
  });
  if (exact.length > 0) return exact;

  return sorted.filter((a) => {
    const nameNorm = a.name.trim().toLowerCase();
    const slugNorm = a.slug.trim().toLowerCase();
    const haystack = `${nameNorm} ${slugNorm}`;
    const compact = haystack.replace(/[^a-z0-9]/g, "");
    return tokens.every((tok) => haystack.includes(tok)) || compact.includes(qCompact);
  });
}

/** Hides pre-tenancy owner payments in Tenant mode unless recorded by the current tenant user. */
export function filterTenantVisiblePayments<
  T extends { flat_id: string; paid_on: string; recorded_by?: string | null },
>(
  allPayments: T[],
  account: { id: string; tenant_start?: string | null },
  isTenantView: boolean,
  userId: string | null,
): T[] {
  return allPayments.filter((p) => {
    if (p.flat_id !== account.id) return false;
    if (
      isTenantView &&
      account.tenant_start &&
      p.paid_on &&
      p.paid_on < account.tenant_start &&
      (!userId || p.recorded_by !== userId)
    ) {
      return false;
    }
    return true;
  });
}

/** Reads the last non-admin society pinned on this device as the default login apartment. */
export function readPinnedSociety(): PinnedSociety | null {
  const raw = safeLocalGet(PINNED_SOCIETY_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PinnedSociety>;
    const id = typeof parsed?.id === "string" ? parsed.id.trim() : "";
    const slug = typeof parsed?.slug === "string" ? parsed.slug.trim() : "";
    const name = typeof parsed?.name === "string" ? parsed.name.trim() : "";
    if (!id || !slug || !name) return null;
    return { id, slug, name };
  } catch {
    return null;
  }
}

/** Saves the signed-in society cleanly so future opens pre-fill it by default. */
export function savePinnedSociety(society: PinnedSociety): void {
  const id = society.id.trim();
  const slug = society.slug.trim();
  const name = society.name.trim();
  if (!id || !slug || !name) return;
  safeLocalSet(PINNED_SOCIETY_KEY, JSON.stringify({ id, slug, name }));
}

/** Clears the locally pinned society so a user or Super Admin can pick another apartment. */
export function clearPinnedSociety(): void {
  safeLocalRemove(PINNED_SOCIETY_KEY);
}

/** Validates a locally pinned society against loaded active societies and refreshes its name/slug. */
export function reconcilePinnedSociety(
  pinned: PinnedSociety | null,
  apartments: readonly ApartmentChoice[],
): PinnedSociety | null {
  if (!pinned) return null;
  const match = apartments.find(
    (a) =>
      a.slug.trim().length > 0 &&
      a.status !== "inactive" &&
      a.status !== "archived" &&
      (a.id === pinned.id || a.slug.toLowerCase() === pinned.slug.toLowerCase()),
  );
  if (!match) return null;
  return {
    id: match.id,
    slug: match.slug.trim(),
    name: match.name.trim(),
  };
}
