import { belongsToSociety, extractRole } from "./society-scope";

export interface TenantCallerAccess {
  isCommitteeManager: boolean;
  isFlatOwner: boolean;
  allowed: boolean;
}

/**
 * Resolves whether the caller may manage an isolated tenant login (`tenant_user_id`) for a flat.
 * Society `admin`/`president` OR the flat's verified `resident_user_id` owner are allowed.
 */
export function resolveTenantLoginCallerAccess(params: {
  callerRole: string | null;
  callerSocietyId: string | null;
  callerUserId: string;
  flatSocietyId: string;
  flatResidentUserId: unknown;
}): TenantCallerAccess {
  const isCommitteeManager =
    params.callerRole === "admin" ||
    (params.callerRole === "president" && belongsToSociety(params.flatSocietyId, params.callerSocietyId));
  const isFlatOwner =
    typeof params.flatResidentUserId === "string" &&
    params.flatResidentUserId.trim().length > 0 &&
    params.flatResidentUserId.trim() === params.callerUserId;

  return {
    isCommitteeManager,
    isFlatOwner,
    allowed: isCommitteeManager || isFlatOwner,
  };
}

export interface TargetTenantAccountValidation {
  ok: boolean;
  error?: string;
  shouldUpdatePassword: boolean;
  linkedExisting: boolean;
}

/**
 * Enforces cross-society, role, owner, and password-update guardrails before linking `tenantUid` to a flat.
 */
export function validateTenantLinkTarget(params: {
  isCommitteeManager: boolean;
  callerUserId: string;
  flatId: string;
  flatSocietyId: string;
  currentFlatTenantUserId: unknown;
  tenantUid: string;
  createdNewAuth: boolean;
  crossSociety: boolean;
  existingRoleDoc: Record<string, unknown> | null;
  societyFlats: Array<Record<string, unknown>>;
}): TargetTenantAccountValidation {
  const existingSoc =
    typeof params.existingRoleDoc?.["society_id"] === "string"
      ? params.existingRoleDoc["society_id"].trim()
      : "";

  if (params.crossSociety || (existingSoc && existingSoc !== params.flatSocietyId)) {
    return {
      ok: false,
      error: "This email is already registered under another society.",
      shouldUpdatePassword: false,
      linkedExisting: false,
    };
  }

  if (params.existingRoleDoc && extractRole(params.existingRoleDoc) !== "resident") {
    return {
      ok: false,
      error: "This email belongs to a committee or admin account.",
      shouldUpdatePassword: false,
      linkedExisting: false,
    };
  }

  if (params.societyFlats.some((f) => f["resident_user_id"] === params.tenantUid)) {
    return {
      ok: false,
      error: "This email is already linked as a flat owner.",
      shouldUpdatePassword: false,
      linkedExisting: false,
    };
  }

  const currentTenantId =
    typeof params.currentFlatTenantUserId === "string" && params.currentFlatTenantUserId.trim()
      ? params.currentFlatTenantUserId.trim()
      : null;

  const otherTenantFlats = params.societyFlats.filter(
    (f) => f["tenant_user_id"] === params.tenantUid && f["id"] !== params.flatId,
  );

  if (!params.createdNewAuth && !params.isCommitteeManager) {
    if (otherTenantFlats.some((f) => f["resident_user_id"] !== params.callerUserId)) {
      return {
        ok: false,
        error: "This email is already linked as a tenant on another owner's flat.",
        shouldUpdatePassword: false,
        linkedExisting: false,
      };
    }

    const isSameFlatTenant = currentTenantId === params.tenantUid;
    const isSameOwnerOtherFlatTenant = otherTenantFlats.some(
      (f) => f["resident_user_id"] === params.callerUserId,
    );

    if (!isSameFlatTenant && !isSameOwnerOtherFlatTenant) {
      return {
        ok: false,
        error:
          "An account with this email already exists. Ask the President/Admin to link it or use a different email.",
        shouldUpdatePassword: false,
        linkedExisting: false,
      };
    }

    // Owners may update the password only when this tenant account belongs exclusively to this flat.
    const canResetPassword = isSameFlatTenant && otherTenantFlats.length === 0;
    return {
      ok: true,
      shouldUpdatePassword: canResetPassword,
      linkedExisting: !canResetPassword,
    };
  }

  const shouldUpdatePassword = !params.createdNewAuth && otherTenantFlats.length === 0;
  return {
    ok: true,
    shouldUpdatePassword,
    linkedExisting: !params.createdNewAuth && !shouldUpdatePassword,
  };
}
