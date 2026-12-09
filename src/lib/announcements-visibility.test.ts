import { describe, expect, it } from "vitest";
import { isAnnouncementVisibleSince, isOldAnnouncement, societyDateFromTimestamp } from "./accounting-date";

describe("announcement login-date filtering and old cleanup helpers", () => {
  it("converts UTC ISO timestamps into Asia/Kolkata society calendar dates", () => {
    expect(societyDateFromTimestamp("2026-12-08T20:00:00.000Z")).toBe("2026-12-09");
    expect(societyDateFromTimestamp("2026-12-08T14:00:00.000Z")).toBe("2026-12-08");
    expect(societyDateFromTimestamp("2026-12-09")).toBe("2026-12-09");
    expect(societyDateFromTimestamp("")).toBeNull();
  });

  it("hides announcements posted before the user's day of login", () => {
    const dec07 = { created_at: "2026-12-07T09:00:00.000Z", event_date: "2026-12-07" };
    const dec08 = { created_at: "2026-12-08T10:00:00.000Z", event_date: "2026-12-08" };
    const dec09 = { created_at: "2026-12-09T06:00:00.000Z", event_date: "2026-12-09" };
    const dec12UpcomingPostedDec09 = { created_at: "2026-12-09T06:00:00.000Z", event_date: "2026-12-12" };

    expect(isAnnouncementVisibleSince(dec07, "2026-12-09")).toBe(false);
    expect(isAnnouncementVisibleSince(dec08, "2026-12-09")).toBe(false);
    expect(isAnnouncementVisibleSince(dec09, "2026-12-09")).toBe(true);
    expect(isAnnouncementVisibleSince(dec12UpcomingPostedDec09, "2026-12-09")).toBe(true);
    expect(isAnnouncementVisibleSince(dec07, null)).toBe(true);
  });

  it("marks past announcements as old for committee cleanup", () => {
    expect(isOldAnnouncement({ event_date: "2026-12-08", expires_on: null }, "2026-12-09")).toBe(true);
    expect(isOldAnnouncement({ event_date: "2026-12-09", expires_on: null }, "2026-12-09")).toBe(false);
    expect(isOldAnnouncement({ event_date: "2026-12-15", expires_on: "2026-12-08" }, "2026-12-09")).toBe(true);
    expect(isOldAnnouncement({ event_date: "2026-12-07", expires_on: "2026-12-12" }, "2026-12-09")).toBe(false);
  });
});
