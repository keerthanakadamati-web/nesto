import { describe, expect, it } from "vitest";
import { canApproveFinancialReport, reportNeedsUserAction } from "./financial-reports";

describe("financial report approval routing", () => {
  const base = {
    prepared_by: "treasurer-1",
    secretary_reviewed_at: null,
    president_reviewed_at: null,
  };

  it("ignores unsubmitted prepared drafts for President and Secretary", () => {
    const draft = { ...base, status: "prepared" };
    expect(reportNeedsUserAction(draft, "president", "pres-1", true)).toBe(false);
    expect(reportNeedsUserAction(draft, "secretary", "sec-1", true)).toBe(false);
  });

  it("routes submitted reports to both President and Secretary, never Treasurer or creator", () => {
    const submitted = { ...base, status: "submitted" };
    expect(reportNeedsUserAction(submitted, "president", "pres-1", true)).toBe(true);
    expect(reportNeedsUserAction(submitted, "secretary", "sec-1", true)).toBe(true);
    expect(reportNeedsUserAction(submitted, "treasurer", "treasurer-1", true)).toBe(false);
    expect(reportNeedsUserAction(submitted, "president", "treasurer-1", true)).toBe(false);
  });

  it("enforces Secretary review when present and blocks self-approval", () => {
    const presidentOnlyReviewed = {
      status: "reviewed",
      prepared_by: "treasurer-1",
      president_reviewed_at: "2026-12-04T10:00:00Z",
      secretary_reviewed_at: null,
    };
    expect(canApproveFinancialReport(presidentOnlyReviewed, "president", "pres-1", true)).toBe(false);
    expect(canApproveFinancialReport(presidentOnlyReviewed, "president", "pres-1", false)).toBe(true);

    const bothReviewed = {
      ...presidentOnlyReviewed,
      secretary_reviewed_at: "2026-12-04T10:05:00Z",
    };
    expect(canApproveFinancialReport(bothReviewed, "president", "pres-1", true)).toBe(true);
    expect(canApproveFinancialReport(bothReviewed, "president", "treasurer-1", true)).toBe(false);
    expect(canApproveFinancialReport(bothReviewed, "secretary", "sec-1", true)).toBe(false);
  });
});
