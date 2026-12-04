import { describe, expect, it } from "vitest";
import { buildReceiptResidentRows } from "./receipt";

describe("maintenance receipt details", () => {
  it("shows Resident name for owner-occupied flats without a tenant", () => {
    expect(buildReceiptResidentRows("101", "Keerthana", null)).toEqual([
      ["Flat number", "101"],
      ["Resident name", "Keerthana"],
    ]);
    expect(buildReceiptResidentRows("101", "Keerthana", "   ")).toEqual([
      ["Flat number", "101"],
      ["Resident name", "Keerthana"],
    ]);
  });

  it("shows both Owner name and Tenant name when flat is rented or tenant-occupied", () => {
    expect(buildReceiptResidentRows("102", "Keerthana", "Teja")).toEqual([
      ["Flat number", "102"],
      ["Owner name", "Keerthana"],
      ["Tenant name", "Teja"],
    ]);
  });
});
