import { describe, expect, it } from "vitest";
import { planSocietyDailyReminders } from "@/lib/scheduled-reminders";

describe("planSocietyDailyReminders", () => {
  const afterNineIst = new Date("2026-12-14T04:00:00Z"); // 09:30 Asia/Kolkata on 2026-12-14
  const beforeNineIst = new Date("2026-12-14T02:22:00Z"); // 07:52 Asia/Kolkata on 2026-12-14

  it("stays inactive when reminders_enabled is not true or before reminder_time", () => {
    expect(
      planSocietyDailyReminders({
        societyId: "lab1",
        settings: { reminders_enabled: false, reminder_start_day: 1, reminder_time: "09:00:00", reminder_timezone: "Asia/Kolkata" },
        rootFlats: [{ id: "f1", society_id: "lab1", flat_number: "101", billing_start: "2026-12", resident_user_id: "u1" }],
        subFlats: [],
        rootPayments: [],
        subPayments: [],
        rootRates: [],
        subRates: [],
        rootBills: [],
        subBills: [],
        now: afterNineIst,
      }),
    ).toMatchObject({ active: false, reminders: [] });

    expect(
      planSocietyDailyReminders({
        societyId: "lab1",
        settings: { reminders_enabled: true, reminder_start_day: 1, reminder_time: "09:00:00", reminder_timezone: "Asia/Kolkata" },
        rootFlats: [{ id: "f1", society_id: "lab1", flat_number: "101", billing_start: "2026-12", resident_user_id: "u1" }],
        subFlats: [],
        rootPayments: [],
        subPayments: [],
        rootRates: [],
        subRates: [],
        rootBills: [],
        subBills: [],
        now: beforeNineIst,
      }),
    ).toMatchObject({ active: false, reminders: [] });
  });

  it("plans daily maintenance and owner house-tax push reminders for unpaid flats using society slug URLs", () => {
    const plan = planSocietyDailyReminders({
      societyId: "lab1",
      societySlug: "labanyaenclave",
      settings: {
        reminders_enabled: true,
        reminder_start_day: 1,
        reminder_time: "09:00:00",
        reminder_timezone: "Asia/Kolkata",
        monthly_amount: 1500,
        due_day: 1,
      },
      rootFlats: [
        {
          id: "f101",
          society_id: "lab1",
          flat_number: "101",
          billing_start: "2026-12",
          resident_user_id: "u-owner1",
          occupancy: "rented",
          tenant_user_id: "u-tenant1",
          house_tax_amount: 2400,
          house_tax_due_date: "2026-12-16",
          house_tax_remind_days: 5,
        },
        {
          id: "f102",
          society_id: "lab1",
          flat_number: "102",
          billing_start: "2026-12",
          resident_user_id: "u-owner2",
          house_tax_due_date: "2027-03-31",
        },
      ],
      subFlats: [],
      rootPayments: [
        { id: "p1", society_id: "lab1", flat_id: "f102", amount: 1500, paid_on: "2026-12-05", status: "confirmed" },
      ],
      subPayments: [],
      rootRates: [],
      subRates: [{ id: "2026-11", society_id: "lab1", effective_month: "2026-11-01", monthly_amount: 1500, due_day: 1, fy_start_month: 4 }],
      rootBills: [],
      subBills: [],
      now: afterNineIst,
    });

    expect(plan.active).toBe(true);
    expect(plan.today).toBe("2026-12-14");
    expect(plan.reminders).toHaveLength(2);
    expect(plan.reminders[0]).toMatchObject({
      eventType: "maintenance_reminder",
      eventId: "f101-2026-12-14",
      userIds: ["u-owner1", "u-tenant1"],
      url: "/labanyaenclave/my-maintenance",
    });
    expect(plan.reminders[0]?.body).toContain("Flat 101");
    expect(plan.reminders[0]?.body).toContain("₹1,500");

    expect(plan.reminders[1]).toMatchObject({
      eventType: "house_tax_reminder",
      userIds: ["u-owner1"],
      url: "/labanyaenclave/my-flat",
    });
  });
});
