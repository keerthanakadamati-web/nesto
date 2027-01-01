// Rules for the shared flat registration form (mirrored by the database).
export type Registration = {
  flat_number: string; floor: string; owner_name: string; mobile: string; owner_email: string;
  occupancy: "owner" | "rented"; tenant_name: string; tenant_phone: string; tenant_email: string;
  members_count: string;
  parking_slot: string; vehicle_type: string; vehicle_numbers: string;
  house_tax_number: string; aadhaar_number: string;
};
const MOBILE = /^[6-9]\d{9}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Parse whole-number household member count (1..50); returns null when missing or invalid. */
export function parseMembersCount(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 1 && raw <= 50 ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
  }
  return null;
}

export function validateRegistration(v: Registration): string | null {
  if (!v.flat_number.trim()) return "Please enter your flat number.";
  if (!v.owner_name.trim()) return "Please enter the owner name.";
  if (!MOBILE.test(v.mobile.trim())) return "Please enter a valid 10-digit mobile number.";
  if (!v.owner_email.trim()) return "Please enter the owner email address.";
  if (!EMAIL.test(v.owner_email.trim())) return "Please enter a valid email address.";
  if (v.members_count.trim() && parseMembersCount(v.members_count) === null) {
    return "Please enter the number of family members (1 to 50).";
  }
  const cleanAadhaar = v.aadhaar_number.replace(/\s/g, "");
  if (cleanAadhaar && !/^\d{12}$/.test(cleanAadhaar)) return "Aadhaar number must be 12 digits.";
  if (v.occupancy === "rented") {
    if (!v.tenant_name.trim()) return "Please enter the tenant name.";
    if (!MOBILE.test(v.tenant_phone.trim())) return "Please enter a valid 10-digit tenant mobile number.";
    if (!v.tenant_email.trim()) return "Please enter the tenant email address.";
    if (!EMAIL.test(v.tenant_email.trim())) return "Please enter a valid tenant email address.";
    if (v.tenant_email.trim().toLowerCase() === v.owner_email.trim().toLowerCase()) {
      return "Tenant email must be different from owner email.";
    }
  }
  return null;
}
export function normalizeFlatKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function findDuplicateRegistrationGroups<
  T extends { flat_number: string; status?: string | null; created_at?: string | null },
>(rows: readonly T[]): { key: string; flatNumber: string; entries: T[] }[] {
  const byKey = new Map<string, T[]>();
  for (const r of rows) {
    if (r.status !== "imported") continue;
    const key = normalizeFlatKey(r.flat_number);
    if (!key) continue;
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }
  const groups: { key: string; flatNumber: string; entries: T[] }[] = [];
  for (const [key, list] of byKey.entries()) {
    if (list.length > 1) {
      const sorted = [...list].sort((a, b) =>
        String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
      );
      groups.push({
        key,
        flatNumber: String(sorted[0]?.flat_number ?? key).trim(),
        entries: sorted,
      });
    }
  }
  return groups.sort((a, b) => a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }));
}

export const maskAadhaar = (a?: string | null) => {
  const clean = (a ?? "").trim();
  return clean ? `XXXX XXXX ${clean.slice(-4)}` : "";
};
export function whatsappInvite(societyName: string, link: string) {
  const text = [
    `🏢 *${societyName} – Flat Details*`,
    "",
    "Dear Residents,",
    "Please fill your flat details for our society portal. It takes only 2 minutes and no login is needed.",
    "",
    `👉 ${link}`,
    "",
    "Your details are private and seen only by the committee.",
    "",
    "Thank you,",
    "Managing Committee",
  ].join("\n");
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
