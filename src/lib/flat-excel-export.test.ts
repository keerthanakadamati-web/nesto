import { describe, expect, it } from "vitest";
import {
  buildFlatExportTable,
  summarizeSocietyMembers,
  type FlatExportRecord,
} from "./flat-excel-export";

const sampleRows: FlatExportRecord[] = [
  {
    flat_number: "101",
    owner_name: "Ramesh Kumar",
    floor: "1st",
    mobile: "9876543210",
    owner_email: "ramesh@example.com",
    occupancy: "owner",
    members_count: 4,
    parking_slot: "P-101",
    vehicle_type: "4-wheeler",
    vehicle_numbers: "AP31AB1234",
    house_tax_number: "HT-101",
    aadhaar_number: "123412341234",
  },
  {
    flat_number: "102",
    owner_name: "Sita Devi",
    floor: "1st",
    mobile: "9848011122",
    occupancy: "rented",
    members_count: 3,
    tenant_name: "Anil Rao",
    tenant_phone: "9848099105",
    aadhaar_number: "999988887777",
  },
];

describe("flat excel export", () => {
  it("exports all columns including Family members and total society members row in whole-file mode", () => {
    const res = buildFlatExportTable(sampleRows, {
      mode: "all",
      selectedColumns: [],
      includeSubmissionMeta: false,
    });
    expect(res.headers).toContain("Flat");
    expect(res.headers).toContain("Owner");
    expect(res.headers).toContain("Family members");
    expect(res.headers).not.toContain("Status");
    expect(res.totalMembers).toBe(7);
    expect(res.recordedFlatsCount).toBe(2);
    const totalRow = res.aoaRows[res.aoaRows.length - 1];
    const membersIdx = res.headers.indexOf("Family members");
    expect(totalRow?.[0]).toBe("Total");
    expect(totalRow?.[1]).toBe("2 flats");
    expect(totalRow?.[membersIdx]).toBe(7);
  });

  it("always keeps Flat and Owner first when exporting selected columns only", () => {
    const res = buildFlatExportTable(sampleRows, {
      mode: "columns",
      selectedColumns: ["members_count", "parking_slot"],
    });
    expect(res.headers).toEqual(["Flat", "Owner", "Family members", "Parking"]);
    expect(res.aoaRows[1]).toEqual(["101", "Ramesh Kumar", 4, "P-101"]);
    expect(res.aoaRows[2]).toEqual(["102", "Sita Devi", 3, ""]);
    expect(res.aoaRows[res.aoaRows.length - 1]).toEqual(["Total", "2 flats", 7, ""]);
  });

  it("omits the summary row when Family members column is not selected", () => {
    const res = buildFlatExportTable(sampleRows, {
      mode: "columns",
      selectedColumns: ["parking_slot", "vehicle_numbers"],
    });
    expect(res.headers).toEqual(["Flat", "Owner", "Parking", "Vehicle numbers"]);
    expect(res.aoaRows).toHaveLength(3);
  });

  it("summarizes society members accurately across partial records", () => {
    const s = summarizeSocietyMembers([
      { members_count: 5 },
      { members_count: null },
      { members_count: "3" },
      { members_count: 0 },
    ]);
    expect(s).toEqual({ flatCount: 4, totalMembers: 8, recordedFlatsCount: 2 });
  });
});
