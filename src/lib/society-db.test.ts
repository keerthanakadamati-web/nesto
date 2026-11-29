import { describe, expect, it } from "vitest";
import { societyCollectionPath, societyFundYearDocPath, societyRateDocPath, societySettingsDocPath } from "./society-db";

describe("society-scoped Firestore paths", () => {
  it("isolates settings per society without collisions", () => {
    expect(societySettingsDocPath("s1")).toEqual(["societies", "s1", "settings", "current"]);
    expect(societySettingsDocPath("s2")).toEqual(["societies", "s2", "settings", "current"]);
    expect(societySettingsDocPath(null)).toEqual(["society_settings", "current"]);
  });

  it("isolates maintenance rates per society and month", () => {
    expect(societyRateDocPath("2026-12-01", "s1")).toEqual(["societies", "s1", "maintenance_rates", "2026-12"]);
    expect(societyRateDocPath("2026-12-01", "s2")).toEqual(["societies", "s2", "maintenance_rates", "2026-12"]);
    expect(societyRateDocPath("2026-12", "")).toEqual(["maintenance_rates", "2026-12"]);
  });

  it("scopes subcollections under societies/{societyId}", () => {
    expect(societyCollectionPath("s1", "flats")).toEqual(["societies", "s1", "flats"]);
    expect(societyCollectionPath("s2", "flats")).toEqual(["societies", "s2", "flats"]);
    expect(societyCollectionPath(undefined, "flats")).toEqual(["flats"]);
  });

  it("isolates corpus fund years per society", () => {
    expect(societyFundYearDocPath(2026, "s1")).toEqual(["societies", "s1", "fund_years", "2026"]);
    expect(societyFundYearDocPath(2026, "s3")).toEqual(["societies", "s3", "fund_years", "2026"]);
    expect(societyFundYearDocPath(2026, null)).toEqual(["fund_years", "2026"]);
  });
});
