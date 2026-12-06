import { describe, expect, it } from "vitest";
import { evaluateMaintenanceReminderWindow } from "./reminder-window";

describe("evaluateMaintenanceReminderWindow", () => {
  const sampleInstant = new Date("2026-12-06T07:00:00Z"); // 12:30 Asia/Kolkata on 2026-12-06

  it("activates when reminders are enabled, day >= startDay, and local time >= reminderTime", () => {
    const res = evaluateMaintenanceReminderWindow(
      {
        reminders_enabled: true,
        reminder_start_day: 5,
        reminder_time: "09:00:00",
        reminder_timezone: "Asia/Kolkata",
      },
      sampleInstant,
    );
    expect(res.today).toBe("2026-12-06");
    expect(res.hhmm).toBe("12:30");
    expect(res.isActive).toBe(true);
  });

  it("stays inactive before the configured reminder_time or startDay, or when disabled", () => {
    expect(
      evaluateMaintenanceReminderWindow(
        {
          reminders_enabled: true,
          reminder_start_day: 6,
          reminder_time: "14:00:00",
          reminder_timezone: "Asia/Kolkata",
        },
        sampleInstant,
      ).isActive,
    ).toBe(false);

    expect(
      evaluateMaintenanceReminderWindow(
        {
          reminders_enabled: true,
          reminder_start_day: 10,
          reminder_time: "09:00:00",
          reminder_timezone: "Asia/Kolkata",
        },
        sampleInstant,
      ).isActive,
    ).toBe(false);

    expect(
      evaluateMaintenanceReminderWindow(
        {
          reminders_enabled: false,
          reminder_start_day: 1,
          reminder_time: "00:00:00",
        },
        sampleInstant,
      ).isActive,
    ).toBe(false);
  });

  it("falls back safely to Asia/Kolkata when timezone is invalid", () => {
    const res = evaluateMaintenanceReminderWindow(
      {
        reminders_enabled: true,
        reminder_start_day: 1,
        reminder_time: "09:00",
        reminder_timezone: "Invalid/Zone",
      },
      sampleInstant,
    );
    expect(res.today).toBe("2026-12-06");
    expect(res.isActive).toBe(true);
  });
});
