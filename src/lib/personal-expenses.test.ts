import { describe, expect, it } from "vitest";
import {
  personalExpensesCsv,
  recurringCarryOverCandidates,
  shiftMonth,
  summarizePersonalMonth,
  type PersonalExpense,
} from "./personal-expenses";

const sample: PersonalExpense[] = [
  {
    id: "e1",
    user_id: "u1",
    society_id: "s0",
    expense_date: "2026-11-05",
    expense_month: "2026-11",
    category: "Maid & Cook",
    amount: 4500,
    method: "upi",
    note: "Monthly maid",
    is_recurring: true,
    created_at: "2026-11-05T09:00:00Z",
  },
  {
    id: "e2",
    user_id: "u1",
    society_id: "s0",
    expense_date: "2026-12-02",
    expense_month: "2026-12",
    category: "Groceries",
    amount: 1200,
    method: "upi",
    note: "Supermarket",
    is_recurring: false,
    created_at: "2026-12-02T08:00:00Z",
  },
  {
    id: "e3",
    user_id: "u1",
    society_id: "s0",
    expense_date: "2026-12-01",
    expense_month: "2026-12",
    category: "Milk & Veg",
    amount: 300,
    method: "cash",
    note: "Morning veggies",
    is_recurring: false,
    created_at: "2026-12-01T08:00:00Z",
  },
];

describe("personal monthly expense tracker helpers", () => {
  it("groups expenses by day, calculates daily average and budget progress", () => {
    const summary = summarizePersonalMonth(sample, "2026-12", 15000, "2026-12-02");
    expect(summary.monthTotal).toBe(1500);
    expect(summary.todayTotal).toBe(1200);
    expect(summary.dailyAverage).toBe(750);
    expect(summary.groups).toHaveLength(2);
    expect(summary.groups[0]?.date).toBe("2026-12-02");
    expect(summary.categoryTotals[0]?.category).toBe("Groceries");
    expect(summary.budgetRemaining).toBe(13500);
    expect(summary.budgetPercent).toBe(10);
  });

  it("carries over previous month recurring items once without duplicating", () => {
    expect(shiftMonth("2026-12", -1)).toBe("2026-11");
    const candidates = recurringCarryOverCandidates(sample, "2026-12");
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.expense_date).toBe("2026-12-05");
    expect(candidates[0]?.category).toBe("Maid & Cook");

    const alreadyCopied: PersonalExpense[] = [
      ...sample,
      { ...candidates[0]!, id: "e4", created_at: "2026-12-02T10:00:00Z" },
    ];
    expect(recurringCarryOverCandidates(alreadyCopied, "2026-12")).toHaveLength(0);
  });

  it("escapes CSV formula prefixes safely", () => {
    const csv = personalExpensesCsv(
      [{ ...sample[1]!, note: "=cmd|' /C calc'!A0" }],
      "2026-12",
    );
    expect(csv).toContain(`"'=cmd|' /C calc'!A0"`);
    expect(csv).toContain("Total Spent");
  });
});
