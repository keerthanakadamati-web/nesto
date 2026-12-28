import { expect, test } from "vitest";
import { flatMonthCollectionBreakdown, maintenanceStatement, monthBounds, previousMonthOf } from "../src/lib/maintenance";
const flat = { id: "flat", billing_start: "2026-01-01" };
const payment = (amount, paid_on, status = "confirmed") => ({ flat_id: "flat", amount, paid_on, status });
test("monthly due date is the first and existing billing remains 1500", () => {
  expect(maintenanceStatement(flat, [], "2026-02")).toMatchObject({ billed: 1500, previous: 1500, outstanding: 3000, paid: 0, status: "outstanding", dueDate: "2026-02-01" });
});
test("confirmed partial payments clear oldest dues first", () => {
  const s = maintenanceStatement(flat, [payment(500, "2026-02-10")], "2026-02");
  expect(s.previous).toBe(1000); expect(s.outstanding).toBe(2500); expect(s.status).toBe("partial");
});
test("pending online payments never reduce dues", () => {
  expect(maintenanceStatement(flat, [payment(3000, "2026-02-10", "pending")], "2026-02").outstanding).toBe(3000);
});
test("later payments do not change historical statements", () => {
  expect(maintenanceStatement(flat, [payment(3000, "2026-03-01")], "2026-02").outstanding).toBe(3000);
});
test("full confirmed payment clears dues", () => {
  expect(maintenanceStatement(flat, [payment(3000, "2026-02-10")], "2026-02").status).toBe("paid");
});
test("no bills before billing start and December advances into next year", () => {
  expect(maintenanceStatement(flat, [], "2025-12").billed).toBe(0);
  expect(monthBounds("2026-12").next).toBe("2027-01-01");
  expect(previousMonthOf("2026-01")).toBe("2025-12");
});
test("flatMonthCollectionBreakdown splits current-month payments into previous dues cleared, current bill, and advance", () => {
  // Entering March 2026: Jan (1500) + Feb (1500) unpaid = 3000 prior arrears.
  // In March, flat pays 3000 on Mar 05 -> clears 3000 previous dues, leaving March bill (1500) still due.
  const onlyPrevCleared = flatMonthCollectionBreakdown(flat, [payment(3000, "2026-03-05")], "2026-03", [], [], "2026-03-31");
  expect(onlyPrevCleared).toMatchObject({
    priorUnpaidBefore: 3000,
    paidInMonth: 3000,
    clearedPrevious: 3000,
    paidForCurrent: 0,
    paidAsAdvance: 0,
    previousRemaining: 0,
    currentRemaining: 1500,
    totalRemaining: 1500,
  });

  // In March, flat pays 6000 on Mar 05 -> clears 3000 previous dues + 1500 March bill + 1500 advance credit.
  const fullWithAdvance = flatMonthCollectionBreakdown(flat, [payment(6000, "2026-03-05")], "2026-03", [], [], "2026-03-31");
  expect(fullWithAdvance).toMatchObject({
    clearedPrevious: 3000,
    paidForCurrent: 1500,
    paidAsAdvance: 1500,
    previousRemaining: 0,
    currentRemaining: 0,
    totalRemaining: 0,
  });

  // Partial payment (1000) toward prior arrears leaves 2000 prior + 1500 current due.
  const partialPrev = flatMonthCollectionBreakdown(flat, [payment(1000, "2026-03-05")], "2026-03", [], [], "2026-03-31");
  expect(partialPrev).toMatchObject({
    clearedPrevious: 1000,
    paidForCurrent: 0,
    previousRemaining: 2000,
    currentRemaining: 1500,
    totalRemaining: 3500,
  });

  // Prior advance credit from Feb (1500 extra) covers March automatically without March cash.
  const priorAdvanceCoversCur = flatMonthCollectionBreakdown(
    flat,
    [payment(4500, "2026-02-10")],
    "2026-03",
    [],
    [],
    "2026-03-31",
  );
  expect(priorAdvanceCoversCur).toMatchObject({
    priorUnpaidBefore: 0,
    priorCreditBefore: 1500,
    paidInMonth: 0,
    clearedPrevious: 0,
    paidForCurrent: 0,
    totalRemaining: 0,
  });
});