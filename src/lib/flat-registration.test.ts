import { describe, expect, it } from "vitest";
import { findDuplicateRegistrationGroups, maskAadhaar, normalizeFlatKey, parseMembersCount, validateRegistration, type Registration } from "./flat-registration";
import { canApproveFlatRegistration } from "./permissions";
const base: Registration = { flat_number: "101", floor: "1", owner_name: "Ravi", mobile: "9876543210", owner_email: "owner@example.com", occupancy: "owner", tenant_name: "", tenant_phone: "", tenant_email: "", members_count: "", parking_slot: "", vehicle_type: "none", vehicle_numbers: "", house_tax_number: "", aadhaar_number: "" };
describe("flat registration", () => {
  it("accepts a streamlined owner entry without members, parking, house tax, or Aadhaar", () => expect(validateRegistration(base)).toBeNull());
  it("validates family member count (1..50) only when supplied", () => {
    expect(validateRegistration({ ...base, members_count: "" })).toBeNull();
    expect(validateRegistration({ ...base, members_count: "0" })).toMatch(/family members/);
    expect(validateRegistration({ ...base, members_count: "51" })).toMatch(/family members/);
    expect(parseMembersCount("4")).toBe(4);
    expect(parseMembersCount(0)).toBeNull();
  });
  it("validates 12-digit Aadhaar only when supplied", () => {
    expect(validateRegistration({ ...base, aadhaar_number: "" })).toBeNull();
    expect(validateRegistration({ ...base, aadhaar_number: "12345" })).toMatch(/12 digits/);
    expect(validateRegistration({ ...base, aadhaar_number: "123412341234" })).toBeNull();
  });
  it("house tax number is optional", () => expect(validateRegistration({ ...base, house_tax_number: "" })).toBeNull());
  it("rented flats need a tenant name, mobile, and distinct valid tenant email", () => {
    expect(validateRegistration({ ...base, occupancy: "rented" })).toMatch(/tenant name/);
    expect(validateRegistration({ ...base, occupancy: "rented", tenant_name: "Karthik" })).toMatch(/tenant mobile/);
    expect(validateRegistration({ ...base, occupancy: "rented", tenant_name: "Karthik", tenant_phone: "9848099105" })).toMatch(/tenant email/);
    expect(validateRegistration({ ...base, occupancy: "rented", tenant_name: "Karthik", tenant_phone: "9848099105", tenant_email: "bad" })).toMatch(/valid tenant email/);
    expect(validateRegistration({ ...base, occupancy: "rented", tenant_name: "Karthik", tenant_phone: "9848099105", tenant_email: "OWNER@example.com" })).toMatch(/different from owner email/);
    expect(validateRegistration({ ...base, occupancy: "rented", tenant_name: "Karthik", tenant_phone: "9848099105", tenant_email: "tenant@example.com", members_count: "3" })).toBeNull();
  });
  it("masks all but last 4 Aadhaar digits and handles missing Aadhaar", () => {
    expect(maskAadhaar("123412345678")).toBe("XXXX XXXX 5678");
    expect(maskAadhaar(null)).toBe("");
    expect(maskAadhaar("")).toBe("");
  });
  it("normalizes flat keys and groups duplicate imported submissions", () => {
    expect(normalizeFlatKey(" 101  A ")).toBe("101 a");
    const groups = findDuplicateRegistrationGroups([
      { id: "r1", flat_number: "101", status: "imported", created_at: "2026-12-01" },
      { id: "r2", flat_number: " 101 ", status: "imported", created_at: "2026-12-02" },
      { id: "r3", flat_number: "102", status: "imported", created_at: "2026-12-01" },
      { id: "r4", flat_number: "102", status: "pending", created_at: "2026-12-03" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.flatNumber).toBe("101");
    expect(groups[0]?.entries.map((e) => e.id)).toEqual(["r1", "r2"]);
  });
});

import { validateRegistration as vr } from "./flat-registration";
describe("owner email", () => {
  it("is required for the login", () => {
    expect(vr({ ...base, owner_email: "  " })).toBe("Please enter the owner email address.");
    expect(vr({ flat_number: "101", floor: "", owner_name: "A", mobile: "9876543210", owner_email: "bad", occupancy: "owner", tenant_name: "", tenant_phone: "", tenant_email: "", members_count: "2", parking_slot: "", vehicle_type: "none", vehicle_numbers: "", house_tax_number: "", aadhaar_number: "123456789012" })).toBe("Please enter a valid email address.");
  });
});

describe("flat registration approval roles", () => {
  it("allows admin, president, and secretary to approve pending registrations", () => {
    expect(canApproveFlatRegistration("admin")).toBe(true);
    expect(canApproveFlatRegistration("president")).toBe(true);
    expect(canApproveFlatRegistration("secretary")).toBe(true);
    expect(canApproveFlatRegistration("treasurer")).toBe(false);
    expect(canApproveFlatRegistration("resident")).toBe(false);
    expect(canApproveFlatRegistration(null)).toBe(false);
  });
});
