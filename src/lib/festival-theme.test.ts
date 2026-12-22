import { describe, expect, it } from "vitest";
import {
  DEFAULT_FESTIVAL_CONFIG,
  getNextAutoFestival,
  normalizeFestivalConfig,
  resolveActiveFestival,
  shiftIsoDate,
} from "./festival-theme";

describe("festival-theme scheduling", () => {
  it("activates Christmas 4 days before (Dec 21) and stops automatically on Dec 26", () => {
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-20")).toBeNull();
    const dec21 = resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-21");
    expect(dec21?.presetId).toBe("christmas");
    expect(dec21?.startDate).toBe("2026-12-21");
    expect(dec21?.endDate).toBe("2026-12-25");

    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-22")?.presetId).toBe("christmas");
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-25")?.presetId).toBe("christmas");
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-26")).toBeNull();
  });

  it("handles year rollover cleanly for New Year (starts Dec 28) and Sankranti 2-day duration", () => {
    const dec28 = resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2026-12-28");
    expect(dec28?.presetId).toBe("newyear");
    expect(dec28?.festivalDate).toBe("2027-01-01");

    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2027-01-02")).toBeNull();
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2027-01-10")?.presetId).toBe("sankranti");
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2027-01-15")?.presetId).toBe("sankranti");
    expect(resolveActiveFestival(DEFAULT_FESTIVAL_CONFIG, "2027-01-16")).toBeNull();
  });

  it("respects manual Diwali override dates with custom title & wish and off switch", () => {
    const diwaliCfg = normalizeFestivalConfig({
      mode: "manual",
      presetId: "diwali",
      festivalDate: "2026-11-08",
      daysBefore: 4,
      daysAfter: 0,
      durationDays: 2,
      customTitle: "Diwali Celebrations",
      customMessage: "Warm Diwali wishes to all apartments!",
    });

    expect(resolveActiveFestival(diwaliCfg, "2026-11-03")).toBeNull();
    const active = resolveActiveFestival(diwaliCfg, "2026-11-04");
    expect(active?.title).toBe("Diwali Celebrations");
    expect(active?.message).toBe("Warm Diwali wishes to all apartments!");
    expect(resolveActiveFestival(diwaliCfg, "2026-11-09")?.presetId).toBe("diwali");
    expect(resolveActiveFestival(diwaliCfg, "2026-11-10")).toBeNull();

    expect(resolveActiveFestival({ ...diwaliCfg, mode: "off" }, "2026-11-08")).toBeNull();
  });

  it("computes shiftIsoDate across month/year boundaries and finds next auto festival", () => {
    expect(shiftIsoDate("2027-01-01", -4)).toBe("2026-12-28");
    const next = getNextAutoFestival(4, "2026-12-26");
    expect(next?.presetId).toBe("newyear");
    expect(next?.startDate).toBe("2026-12-28");
  });
});
