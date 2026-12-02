import { describe, expect, it } from "vitest";
import {
  currentHouseTaxPeriod,
  evaluateHouseTaxReminder,
  houseTaxStatusCsv,
  safeHttpUrl,
  summarizeSocietyHouseTax,
  whatsappHouseTaxReminderUrl,
} from "./house-tax";

describe("house tax reminder helpers", () => {
  it("computes H1, H2, and annual Indian FY periods correctly", () => {
    expect(currentHouseTaxPeriod("2026-04-15", "half-yearly")).toEqual({
      key: "FY2026-27-H1",
      label: "FY 2026–27 · H1 (Apr–Sep)",
      defaultDueDate: "2026-04-30",
    });
    expect(currentHouseTaxPeriod("2026-12-02", "half-yearly")).toEqual({
      key: "FY2026-27-H2",
      label: "FY 2026–27 · H2 (Oct–Mar)",
      defaultDueDate: "2026-10-15",
    });
    expect(currentHouseTaxPeriod("2027-02-10", "annual")).toEqual({
      key: "FY2026-27",
      label: "FY 2026–27 (Annual)",
      defaultDueDate: "2026-04-30",
    });
  });

  it("flags due-soon and overdue reminders when unpaid", () => {
    const dueSoon = evaluateHouseTaxReminder(
      {
        id: "f1",
        flat_number: "101",
        house_tax_number: "PTIN-101",
        house_tax_cycle: "half-yearly",
        house_tax_due_date: "2026-12-10",
        house_tax_remind_days: 15,
        house_tax_amount: 3200,
      },
      "2026-12-02",
    );
    expect(dueSoon.state).toBe("due-soon");
    expect(dueSoon.shouldRemind).toBe(true);
    expect(dueSoon.daysLeft).toBe(8);

    const overdue = evaluateHouseTaxReminder(
      {
        id: "f1",
        flat_number: "101",
        house_tax_cycle: "half-yearly",
        house_tax_due_date: "2026-11-30",
      },
      "2026-12-02",
    );
    expect(overdue.state).toBe("overdue");
    expect(overdue.shouldRemind).toBe(true);
    expect(overdue.daysLeft).toBe(-2);
  });

  it("clears reminder once current period is marked paid and sanitizes portal URLs", () => {
    const paid = evaluateHouseTaxReminder(
      {
        id: "f1",
        flat_number: "101",
        house_tax_cycle: "half-yearly",
        house_tax_due_date: "2026-12-10",
        house_tax_portal_url: "javascript:alert(1)",
        house_tax_paid_cycles: {
          "FY2026-27-H2": { paid_on: "2026-12-01", amount: 3200, reference: "GHMC-991" },
        },
      },
      "2026-12-02",
    );
    expect(paid.state).toBe("paid");
    expect(paid.shouldRemind).toBe(false);
    expect(paid.portalUrl).toBeNull();
    expect(paid.paidRecord?.reference).toBe("GHMC-991");
    expect(safeHttpUrl("https://ghmc.gov.in")).toBe("https://ghmc.gov.in/");
  });

  it("summarizes paid vs unpaid flats for the president and exports safe CSV", () => {
    const summary = summarizeSocietyHouseTax(
      [
        {
          id: "f2",
          flat_number: "102",
          resident_name: "Priya Nair",
          mobile: "9848010102",
          house_tax_number: "PTIN-102",
          house_tax_due_date: "2026-11-30",
        },
        {
          id: "f1",
          flat_number: "101",
          resident_name: "=Santhosh",
          mobile: "9848010101",
          house_tax_number: "PTIN-101",
          house_tax_paid_cycles: {
            "FY2026-27-H2": { paid_on: "2026-12-01", amount: 3200, reference: "GHMC-101" },
          },
        },
      ],
      "2026-12-02",
    );
    expect(summary.counts).toEqual({
      total: 2,
      paid: 1,
      unpaid: 1,
      overdue: 1,
      dueSoon: 0,
    });
    expect(summary.rows[0]?.flatNumber).toBe("101");
    expect(summary.rows[0]?.status.state).toBe("paid");
    expect(summary.rows[1]?.status.state).toBe("overdue");

    const csv = houseTaxStatusCsv(summary.rows, "SadanCloud Demo");
    expect(csv).toContain(`"'=Santhosh"`);
    expect(csv).toContain("GHMC-101");
    expect(csv).toContain("Overdue");

    const wa = whatsappHouseTaxReminderUrl({
      phone: "9848010102",
      flatNumber: "102",
      residentName: "Priya Nair",
      periodLabel: "FY 2026–27 · H2 (Oct–Mar)",
      taxNumber: "PTIN-102",
      dueDate: "2026-11-30",
      societyName: "SadanCloud Demo",
    });
    expect(wa).toContain("https://wa.me/919848010102?text=");
    expect(wa).toContain("PTIN-102");
  });
});
