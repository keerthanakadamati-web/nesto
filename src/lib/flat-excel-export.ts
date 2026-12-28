import { parseMembersCount } from "./flat-registration";

export type FlatExportColumnKey =
  | "flat"
  | "owner"
  | "floor"
  | "mobile"
  | "email"
  | "occupancy"
  | "members_count"
  | "tenant_name"
  | "tenant_phone"
  | "tenant_email"
  | "parking_slot"
  | "vehicle_type"
  | "vehicle_numbers"
  | "house_tax_number"
  | "aadhaar_number"
  | "status"
  | "created_at";

export type FlatExportRecord = {
  flat_number: string;
  owner_name: string;
  floor?: string | null;
  mobile?: string | null;
  owner_email?: string | null;
  occupancy?: string | null;
  members_count?: number | string | null;
  tenant_name?: string | null;
  tenant_phone?: string | null;
  tenant_email?: string | null;
  parking_slot?: string | null;
  vehicle_type?: string | null;
  vehicle_numbers?: string | null;
  house_tax_number?: string | null;
  aadhaar_number?: string | null;
  status?: string | null;
  created_at?: string | null;
};

export type FlatExportColumnDef = {
  key: FlatExportColumnKey;
  label: string;
  locked?: boolean;
  submissionOnly?: boolean;
};

export const FLAT_EXPORT_COLUMNS: readonly FlatExportColumnDef[] = [
  { key: "flat", label: "Flat", locked: true },
  { key: "owner", label: "Owner", locked: true },
  { key: "occupancy", label: "Lives here" },
  { key: "members_count", label: "Family members" },
  { key: "mobile", label: "Mobile" },
  { key: "email", label: "Email" },
  { key: "floor", label: "Floor" },
  { key: "tenant_name", label: "Tenant" },
  { key: "tenant_phone", label: "Tenant mobile" },
  { key: "tenant_email", label: "Tenant email" },
  { key: "parking_slot", label: "Parking" },
  { key: "vehicle_type", label: "Vehicle" },
  { key: "vehicle_numbers", label: "Vehicle numbers" },
  { key: "house_tax_number", label: "House tax no." },
  { key: "aadhaar_number", label: "Aadhaar" },
  { key: "status", label: "Status", submissionOnly: true },
  { key: "created_at", label: "Sent on", submissionOnly: true },
] as const;

export const FLAT_EXPORT_PRESETS: readonly {
  id: string;
  label: string;
  columns: readonly FlatExportColumnKey[];
}[] = [
  { id: "family", label: "Family Members", columns: ["occupancy", "members_count"] },
  { id: "contacts", label: "Contacts", columns: ["mobile", "email", "occupancy", "tenant_name", "tenant_phone"] },
  { id: "vehicles", label: "Parking & Vehicles", columns: ["parking_slot", "vehicle_type", "vehicle_numbers"] },
  { id: "compliance", label: "House Tax & Aadhaar", columns: ["house_tax_number", "aadhaar_number"] },
] as const;

export function summarizeSocietyMembers(rows: readonly { members_count?: number | string | null }[]) {
  let totalMembers = 0;
  let recordedFlatsCount = 0;
  for (const r of rows) {
    const parsed = parseMembersCount(r.members_count);
    if (parsed !== null) {
      totalMembers += parsed;
      recordedFlatsCount += 1;
    }
  }
  return {
    flatCount: rows.length,
    totalMembers,
    recordedFlatsCount,
  };
}

function cellValue(row: FlatExportRecord, key: FlatExportColumnKey): string | number {
  switch (key) {
    case "flat":
      return row.flat_number ?? "";
    case "owner":
      return row.owner_name ?? "";
    case "floor":
      return row.floor ?? "";
    case "mobile":
      return row.mobile ?? "";
    case "email":
      return row.owner_email ?? "";
    case "occupancy":
      return row.occupancy === "rented" || row.occupancy === "tenant" ? "Tenant" : "Owner";
    case "members_count": {
      const parsed = parseMembersCount(row.members_count);
      return parsed ?? "";
    }
    case "tenant_name":
      return row.tenant_name ?? "";
    case "tenant_phone":
      return row.tenant_phone ?? "";
    case "tenant_email":
      return row.tenant_email ?? "";
    case "parking_slot":
      return row.parking_slot ?? "";
    case "vehicle_type":
      return row.vehicle_type ?? "";
    case "vehicle_numbers":
      return row.vehicle_numbers ?? "";
    case "house_tax_number":
      return row.house_tax_number ?? "";
    case "aadhaar_number":
      return row.aadhaar_number ?? "";
    case "status":
      return row.status ?? "";
    case "created_at":
      return row.created_at ? String(row.created_at).slice(0, 10) : "";
  }
}

export function resolveExportColumns({
  mode,
  selectedColumns,
  includeSubmissionMeta = false,
}: {
  mode: "all" | "columns";
  selectedColumns: readonly FlatExportColumnKey[];
  includeSubmissionMeta?: boolean;
}): FlatExportColumnDef[] {
  const available = FLAT_EXPORT_COLUMNS.filter(
    (c) => includeSubmissionMeta || !c.submissionOnly,
  );
  if (mode === "all") return [...available];
  const chosen = new Set<FlatExportColumnKey>(selectedColumns);
  return available.filter((c) => c.locked || chosen.has(c.key));
}

export function buildFlatExportTable(
  rows: readonly FlatExportRecord[],
  options: {
    mode: "all" | "columns";
    selectedColumns: readonly FlatExportColumnKey[];
    includeSubmissionMeta?: boolean;
  },
) {
  const columns = resolveExportColumns(options);
  const headers = columns.map((c) => c.label);
  const dataRows = rows.map((row) => columns.map((col) => cellValue(row, col.key)));
  const summary = summarizeSocietyMembers(rows);

  const hasMembersColumn = columns.some((c) => c.key === "members_count");
  const aoaRows: (string | number)[][] = [headers, ...dataRows];

  if (rows.length > 0 && hasMembersColumn) {
    const totalRow = columns.map((col): string | number => {
      if (col.key === "flat") return "Total";
      if (col.key === "owner") return `${rows.length} ${rows.length === 1 ? "flat" : "flats"}`;
      if (col.key === "members_count") return summary.totalMembers;
      return "";
    });
    aoaRows.push([]);
    aoaRows.push(totalRow);
  }

  return {
    columns,
    headers,
    aoaRows,
    ...summary,
  };
}
