import { expect, test } from "vitest";
import { canAddExpenses, canConfirmPayments, canDecideModule } from "../src/lib/permissions";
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
