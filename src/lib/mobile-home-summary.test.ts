import { describe, expect, it } from "vitest";
import {
  countPendingProposalsForRole,
  formatFlatStripBadge,
  summarizeUserFlatsDue,
} from "./mobile-home-summary";

const rates = [
  { id: "r1", effective_month: "2026-01", monthly_amount: 1500, due_day: 10, fy_start_month: 4 },
];

describe("summarizeUserFlatsDue", () => {
  it("returns no flat when user has zero assigned flats", () => {
    const res = summarizeUserFlatsDue([], [], "2026-12", rates, []);
    expect(res).toEqual({
      hasFlat: false,
      flatCount: 0,
      primaryFlatNumber: null,
      flatNumbers: [],
      totalOutstanding: 0,
      totalCredit: 0,
      dueDate: null,
      status: "paid",
    });
  });

  it("computes unpaid due and earliest due date across multiple flats", () => {
    const flats = [
      { id: "f2", flat_number: "302", billing_start: "2026-12" },
      { id: "f1", flat_number: "101", billing_start: "2026-11" },
    ];
    const payments = [
      { flat_id: "f1", amount: 1500, paid_on: "2026-11-05", status: "confirmed" },
    ];
    const res = summarizeUserFlatsDue(flats, payments, "2026-12", rates, []);
    expect(res.hasFlat).toBe(true);
    expect(res.flatCount).toBe(2);
    expect(res.primaryFlatNumber).toBe("101");
    expect(res.flatNumbers).toEqual(["101", "302"]);
    expect(res.totalOutstanding).toBe(3000);
    expect(res.status).toBe("due");
    expect(res.dueDate).toBe("2026-12-10");
  });

  it("marks paid and reports advance credit when payments exceed billed total", () => {
    const flats = [{ id: "f1", flat_number: "205", billing_start: "2026-12" }];
    const payments = [
      { flat_id: "f1", amount: 2500, paid_on: "2026-12-02", status: "confirmed" },
    ];
    const res = summarizeUserFlatsDue(flats, payments, "2026-12", rates, []);
    expect(res.status).toBe("paid");
    expect(res.totalOutstanding).toBe(0);
    expect(res.totalCredit).toBe(1000);
  });
});

describe("formatFlatStripBadge", () => {
  it("formats single and multi-flat labels visibly", () => {
    expect(formatFlatStripBadge(null, 0)).toBe("—");
    expect(formatFlatStripBadge("302", 1, ["302"])).toBe("302");
    expect(formatFlatStripBadge("303", 2, ["303", "304"])).toBe("303, 304");
    expect(formatFlatStripBadge("101", 5, ["101", "102", "201", "301", "302"])).toBe("101, 102, 201, 301 +1");
    expect(formatFlatStripBadge("101", 3)).toBe("101+2");
  });
});

describe("countPendingProposalsForRole", () => {
  const proposals = [
    { status: "pending", society_id: "s1", module: "expenses", submitted_by: "sec-1" },
    { status: "pending", society_id: "s1", module: "payments", submitted_by: "sec-1" },
    { status: "pending", society_id: "s1", module: "expenses", submitted_by: "pres-1" },
    { status: "approved", society_id: "s1", module: "expenses", submitted_by: "sec-1" },
    { status: "pending", society_id: "s2", module: "expenses", submitted_by: "sec-2" },
  ];

  it("routes expense approvals to president and payment approvals to treasurer", () => {
    expect(countPendingProposalsForRole(proposals, "president", "pres-1", "s1")).toBe(1);
    expect(countPendingProposalsForRole(proposals, "treasurer", "treas-1", "s1")).toBe(1);
    expect(countPendingProposalsForRole(proposals, "secretary", "sec-1", "s1")).toBe(2);
    expect(countPendingProposalsForRole(proposals, "resident", "res-1", "s1")).toBe(0);
  });
});
