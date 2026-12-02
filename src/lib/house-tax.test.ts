import { describe, expect, it } from "vitest";
import { currentHouseTaxPeriod, evaluateHouseTaxReminder, safeHttpUrl } from "./house-tax";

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
});
