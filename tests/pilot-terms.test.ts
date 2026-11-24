import { describe, expect, test } from "bun:test";
import { canDownloadAcknowledgments, requiresPilotAcceptance } from "../src/lib/pilot-terms";
describe("pilot acknowledgment rules", () => {
  test("first sign-in requires acceptance", () => {
    expect(requiresPilotAcceptance({ version: "v1.0-pilot", title: "Pilot", text: "Terms", accepted_at: null })).toBe(true);
  });
  test("recorded acceptance does not block subsequent sign-ins", () => {
    expect(requiresPilotAcceptance({ version: "v1.0-pilot", title: "Pilot", text: "Terms", accepted_at: "2026-11-24T07:22:00Z" })).toBe(false);
  });
  test("only Admin can download the acknowledgment register", () => {
    expect(canDownloadAcknowledgments("admin")).toBe(true);
    for (const role of ["president", "secretary", "treasurer", "resident", null] as const) expect(canDownloadAcknowledgments(role)).toBe(false);
  });
});