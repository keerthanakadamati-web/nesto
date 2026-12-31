import { describe, expect, it } from "vitest";
import {
  belongsToSociety,
  clearPinnedSociety,
  extractRole,
  filterApartmentChoices,
  filterTenantVisiblePayments,
  readPinnedSociety,
  reconcilePinnedSociety,
  savePinnedSociety,
  validateSocietyLogin,
} from "./society-scope";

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

  it("hides pre-tenancy owner payments in Tenant view unless recorded by the tenant", () => {
    const payments = [
      { id: "p1", flat_id: "f1", paid_on: "2026-04-05", recorded_by: "owner-1" },
      { id: "p2", flat_id: "f1", paid_on: "2026-08-05", recorded_by: "owner-1" },
      { id: "p3", flat_id: "f1", paid_on: "2026-05-01", recorded_by: "tenant-1" },
      { id: "p4", flat_id: "f2", paid_on: "2026-09-01", recorded_by: "tenant-1" },
    ];
    expect(
      filterTenantVisiblePayments(payments, { id: "f1", tenant_start: "2026-08-01" }, true, "tenant-1").map(
        (p) => p.id,
      ),
    ).toEqual(["p2", "p3"]);
    expect(
      filterTenantVisiblePayments(payments, { id: "f1", tenant_start: "2026-08-01" }, false, "owner-1").map(
        (p) => p.id,
      ),
    ).toEqual(["p1", "p2", "p3"]);
  });

  it("only shows specific apartments matching the typed name or slug", () => {
    const list = [
      { id: "s1", slug: "labanyaenclave", name: "Labanya Enclave", city: "Visakhapatnam", status: "active" },
      { id: "s2", slug: "hill-view-a", name: "Hill View Residency Block A", city: "Visakhapatnam", status: "active" },
      { id: "s3", slug: "hill-view-b", name: "Hill View Residency Block B", city: "Visakhapatnam", status: "active" },
      { id: "s9", slug: "old-soc", name: "Archived Apt", city: "Pune", status: "archived" },
    ];
    expect(filterApartmentChoices(list, "")).toEqual([]);
    expect(filterApartmentChoices(list, "l")).toEqual([]);
    expect(filterApartmentChoices(list, "visakhapatnam")).toEqual([]);
    expect(filterApartmentChoices(list, "labanya").map((a) => a.slug)).toEqual(["labanyaenclave"]);
    expect(filterApartmentChoices(list, "hill view residency block a").map((a) => a.slug)).toEqual(["hill-view-a"]);
    expect(filterApartmentChoices(list, "hill-view").map((a) => a.slug)).toEqual(["hill-view-a", "hill-view-b"]);
    expect(filterApartmentChoices(list, "archived")).toEqual([]);
  });

  it("pins, clears, and reconciles the default society across active apartments", () => {
    clearPinnedSociety();
    expect(readPinnedSociety()).toBeNull();

    savePinnedSociety({ id: "s1", slug: "labanyaenclave", name: "Labanya Enclave" });
    expect(readPinnedSociety()).toEqual({ id: "s1", slug: "labanyaenclave", name: "Labanya Enclave" });

    const list = [
      { id: "s1", slug: "labanyaenclave", name: "Labanya Enclave Phase 1", city: "Visakhapatnam", status: "active" },
      { id: "s9", slug: "old-soc", name: "Archived Apt", city: "Pune", status: "archived" },
    ];
    expect(reconcilePinnedSociety(readPinnedSociety(), list)).toEqual({
      id: "s1",
      slug: "labanyaenclave",
      name: "Labanya Enclave Phase 1",
    });
    expect(reconcilePinnedSociety({ id: "s9", slug: "old-soc", name: "Archived Apt" }, list)).toBeNull();

    clearPinnedSociety();
    expect(readPinnedSociety()).toBeNull();
  });
});
