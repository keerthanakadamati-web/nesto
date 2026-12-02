import { describe, expect, it } from "vitest";
import { belongsToSociety, extractRole, validateSocietyLogin } from "./society-scope";

describe("society-scope helpers", () => {
  it("extracts highest-privilege role from role or roles array", () => {
    expect(extractRole({ role: "president" })).toBe("president");
    expect(extractRole({ roles: ["resident", "treasurer"] })).toBe("treasurer");
    expect(extractRole({ role: "resident", roles: ["secretary"] })).toBe("secretary");
    expect(extractRole(null)).toBe("resident");
  });

  it("isolates societies while keeping legacy missing society_id on s1", () => {
    expect(belongsToSociety(undefined, "s1")).toBe(true);
    expect(belongsToSociety(null, "s1")).toBe(true);
    expect(belongsToSociety("s1", "s1")).toBe(true);
    expect(belongsToSociety("s2", "s1")).toBe(false);
    expect(belongsToSociety(undefined, "s2")).toBe(false);
    expect(belongsToSociety("s2", "s2")).toBe(true);
    expect(belongsToSociety("s2", null)).toBe(false);
    expect(belongsToSociety("s1", "")).toBe(false);
  });

  it("restricts root /auth to admins and dedicated society URLs to matching society_id", () => {
    expect(
      validateSocietyLogin({
        role: "resident",
        userSocietyId: "s1",
        targetSocietyId: "s2",
        targetSocietyName: "Hill View Residency Block A",
        userSocietyName: "Labanya Enclave",
        userSocietySlug: "labanyaenclave",
        userSocietyCode: "s1",
      }),
    ).toEqual({
      allowed: false,
      redirectUrl: "https://sadan.cloud/labanyaenclave",
      message:
        "This account belongs to Labanya Enclave (S1), not Hill View Residency Block A. Please login with your society URL only: https://sadan.cloud/labanyaenclave",
    });

    expect(
      validateSocietyLogin({
        role: "president",
        userSocietyId: "s2",
        targetSocietyId: "s2",
        targetSocietyName: "Hill View Residency Block A",
      }),
    ).toEqual({ allowed: true });

    expect(
      validateSocietyLogin({
        role: "admin",
        userSocietyId: null,
        targetSocietyId: "s3",
      }),
    ).toEqual({ allowed: true });

    expect(
      validateSocietyLogin({
        role: "admin",
        userSocietyId: null,
        targetSocietyId: null,
      }),
    ).toEqual({ allowed: true });

    expect(
      validateSocietyLogin({
        role: "president",
        userSocietyId: "s2",
        targetSocietyId: null,
        userSocietyName: "Hill View Residency Block A",
        userSocietySlug: "hill-view-residency-block-a",
        userSocietyCode: "s2",
      }),
    ).toEqual({
      allowed: false,
      redirectUrl: "https://sadan.cloud/hill-view-residency-block-a",
      message:
        "https://sadan.cloud is for SadanCloud administrators only. Your account belongs to Hill View Residency Block A (S2). Please sign in using your society URL only: https://sadan.cloud/hill-view-residency-block-a",
    });
    expect(
      validateSocietyLogin({
        role: "president",
        userSocietyId: "s0",
        targetSocietyId: null,
        userSocietyName: "SadanCloud Demo",
        userSocietySlug: "sadan-demo",
        userSocietyCode: "s0",
        origin: "https://sadan-preview.keerthana-kadamati.workers.dev",
      }),
    ).toEqual({
      allowed: false,
      redirectUrl: "https://sadan-preview.keerthana-kadamati.workers.dev/sadan-demo",
      message:
        "https://sadan-preview.keerthana-kadamati.workers.dev is for SadanCloud administrators only. Your account belongs to SadanCloud Demo (S0). Please sign in using your society URL only: https://sadan-preview.keerthana-kadamati.workers.dev/sadan-demo",
    });
  });
});
