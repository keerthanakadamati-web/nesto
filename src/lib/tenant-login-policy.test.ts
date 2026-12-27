import { describe, expect, it } from "vitest";
import { resolveTenantLoginCallerAccess, validateTenantLinkTarget } from "./tenant-login-policy";

describe("resolveTenantLoginCallerAccess", () => {
  it("allows society admin and same-society president as committee managers", () => {
    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "admin",
        callerSocietyId: "s0",
        callerUserId: "u-admin",
        flatSocietyId: "s1",
        flatResidentUserId: "u-owner",
      }),
    ).toEqual({ isCommitteeManager: true, isFlatOwner: false, allowed: true });

    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "president",
        callerSocietyId: "s1",
        callerUserId: "u-pres",
        flatSocietyId: "s1",
        flatResidentUserId: "u-owner",
      }),
    ).toEqual({ isCommitteeManager: true, isFlatOwner: false, allowed: true });
  });

  it("blocks cross-society president who does not own the flat", () => {
    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "president",
        callerSocietyId: "s2",
        callerUserId: "u-pres2",
        flatSocietyId: "s1",
        flatResidentUserId: "u-owner",
      }),
    ).toEqual({ isCommitteeManager: false, isFlatOwner: false, allowed: false });
  });

  it("allows the verified flat owner to manage tenant logins on their own flat", () => {
    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "resident",
        callerSocietyId: "s0",
        callerUserId: "u-owner-105",
        flatSocietyId: "s0",
        flatResidentUserId: "u-owner-105",
      }),
    ).toEqual({ isCommitteeManager: false, isFlatOwner: true, allowed: true });
  });

  it("blocks residents, tenants, and other users who do not own the flat", () => {
    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "resident",
        callerSocietyId: "s0",
        callerUserId: "u-other-user",
        flatSocietyId: "s0",
        flatResidentUserId: "u-owner-105",
      }),
    ).toEqual({ isCommitteeManager: false, isFlatOwner: false, allowed: false });

    expect(
      resolveTenantLoginCallerAccess({
        callerRole: "secretary",
        callerSocietyId: "s0",
        callerUserId: "u-sec",
        flatSocietyId: "s0",
        flatResidentUserId: "u-owner-105",
      }),
    ).toEqual({ isCommitteeManager: false, isFlatOwner: false, allowed: false });
  });
});

describe("validateTenantLinkTarget", () => {
  const ownerId = "u-owner";
  const flat105 = { id: "f105", resident_user_id: ownerId, tenant_user_id: "u-t1" };
  const flat202 = { id: "f202", resident_user_id: ownerId, tenant_user_id: null };
  const flat301OtherOwner = { id: "f301", resident_user_id: "u-other-owner", tenant_user_id: "u-t-other" };

  it("allows creating a brand-new tenant account for the flat", () => {
    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-new-tenant",
        createdNewAuth: true,
        crossSociety: false,
        existingRoleDoc: null,
        societyFlats: [flat105, flat202, flat301OtherOwner],
      }),
    ).toEqual({ ok: true, shouldUpdatePassword: false, linkedExisting: false });
  });

  it("allows owner to reset password on their flat's already-linked exclusive tenant", () => {
    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f105",
        flatSocietyId: "s0",
        currentFlatTenantUserId: "u-t1",
        tenantUid: "u-t1",
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "resident", society_id: "s0" },
        societyFlats: [flat105, flat202],
      }),
    ).toEqual({ ok: true, shouldUpdatePassword: true, linkedExisting: false });
  });

  it("allows linking same tenant across the same owner's two flats without overwriting password", () => {
    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-t1",
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "resident", society_id: "s0" },
        societyFlats: [flat105, flat202],
      }),
    ).toEqual({ ok: true, shouldUpdatePassword: false, linkedExisting: true });
  });

  it("blocks owner from linking a tenant from another owner's flat or an unrelated existing account", () => {
    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-t-other",
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "resident", society_id: "s0" },
        societyFlats: [flat105, flat202, flat301OtherOwner],
      }).ok,
    ).toBe(false);

    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-unrelated-unlinked",
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "resident", society_id: "s0" },
        societyFlats: [flat105, flat202],
      }).ok,
    ).toBe(false);
  });

  it("rejects cross-society, committee, and flat owner emails", () => {
    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-cross",
        createdNewAuth: false,
        crossSociety: true,
        existingRoleDoc: null,
        societyFlats: [flat105, flat202],
      }).ok,
    ).toBe(false);

    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: "u-pres",
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "president", society_id: "s0" },
        societyFlats: [flat105, flat202],
      }).ok,
    ).toBe(false);

    expect(
      validateTenantLinkTarget({
        isCommitteeManager: false,
        callerUserId: ownerId,
        flatId: "f202",
        flatSocietyId: "s0",
        currentFlatTenantUserId: null,
        tenantUid: ownerId,
        createdNewAuth: false,
        crossSociety: false,
        existingRoleDoc: { role: "resident", society_id: "s0" },
        societyFlats: [flat105, flat202],
      }).ok,
    ).toBe(false);
  });
});
