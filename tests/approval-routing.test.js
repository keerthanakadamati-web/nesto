import { expect, test } from "vitest";
import { canAddExpenses, canConfirmPayments, canDecideModule, canDecidePayment } from "../src/lib/permissions";
test("Treasurer, not President, approves money collected and Corpus Fund", () => {
  expect(canConfirmPayments("treasurer")).toBe(true);
  expect(canConfirmPayments("president")).toBe(false);
  expect(canDecideModule("treasurer", "payments")).toBe(true);
  expect(canDecideModule("president", "payments")).toBe(false);
  expect(canDecideModule("treasurer", "fund_years")).toBe(true);
  expect(canDecideModule("president", "fund_years")).toBe(false);
});
test("Only President approves expenses; Secretary can view but not approve", () => {
  expect(canDecideModule("president", "expenses")).toBe(true);
  expect(canDecideModule("secretary", "expenses")).toBe(false);
  expect(canDecideModule("treasurer", "expenses")).toBe(false);
});
test("Treasurer can add expenses", () => {
  expect(canAddExpenses("treasurer")).toBe(true);
  expect(canAddExpenses("resident")).toBe(false);
});

test("complaint updates are approved by the President, with the Secretary as backup", () => {
  expect(canDecideModule("president", "complaints")).toBe(true);
  expect(canDecideModule("secretary", "complaints")).toBe(true);
  expect(canDecideModule("treasurer", "complaints")).toBe(false);
  expect(canDecideModule("resident", "complaints")).toBe(false);
});

test("resident payments route ONLY to Treasurer; Treasurer own flat routes ONLY to President", () => {
  const treasurers = new Set(["treasurer-uid"]);
  const residentPayment = { recorded_by: "resident-uid", flat_owner_user_id: "resident-uid" };
  expect(canDecidePayment("treasurer", residentPayment, "treasurer-uid", treasurers)).toBe(true);
  expect(canDecidePayment("president", residentPayment, "president-uid", treasurers)).toBe(false);
  expect(canDecidePayment("secretary", residentPayment, "secretary-uid", treasurers)).toBe(false);

  const treasurerOwnFlatPayment = { recorded_by: "treasurer-uid", flat_owner_user_id: "treasurer-uid" };
  expect(canDecidePayment("treasurer", treasurerOwnFlatPayment, "treasurer-uid", treasurers)).toBe(false);
  expect(canDecidePayment("president", treasurerOwnFlatPayment, "president-uid", treasurers)).toBe(true);

  const tenantPayingTreasurerFlat = { recorded_by: "tenant-uid", flat_owner_user_id: "treasurer-uid", flat_tenant_user_id: "tenant-uid" };
  expect(canDecidePayment("treasurer", tenantPayingTreasurerFlat, "treasurer-uid", treasurers)).toBe(false);
  expect(canDecidePayment("president", tenantPayingTreasurerFlat, "president-uid", treasurers)).toBe(true);
});
