import { societyDate } from "@/lib/accounting-date";
import { csvCell } from "@/lib/report-downloads";

export type HouseTaxCycle = "half-yearly" | "annual";

export type HouseTaxPaidRecord = {
  paid_on: string;
  amount: number | null;
  reference: string | null;
};

export type FlatHouseTaxInput = {
  id: string;
  flat_number: string;
  house_tax_number?: string | null;
  house_tax_cycle?: string | null;
  house_tax_amount?: number | null;
  house_tax_due_date?: string | null;
  house_tax_remind_days?: number | null;
  house_tax_portal_url?: string | null;
  house_tax_paid_cycles?: Record<string, HouseTaxPaidRecord> | null;
};

export type HouseTaxPeriod = {
  key: string;
  label: string;
  defaultDueDate: string;
};

export type HouseTaxStatus = {
  periodKey: string;
  periodLabel: string;
  cycle: HouseTaxCycle;
  dueDate: string;
  remindDays: number;
  amount: number | null;
  taxNumber: string | null;
  portalUrl: string | null;
  paidRecord: HouseTaxPaidRecord | null;
  daysLeft: number;
  state: "paid" | "overdue" | "due-soon" | "upcoming";
  shouldRemind: boolean;
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fyStartYear(isoDate: string): number {
  const [y = 2026, m = 4] = isoDate.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}

export function currentHouseTaxPeriod(today = societyDate(), cycle: HouseTaxCycle = "half-yearly"): HouseTaxPeriod {
  const fyStart = fyStartYear(today);
  const fyShort = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, "0")}`;
  if (cycle === "annual") {
    return {
      key: `FY${fyShort}`,
      label: `FY ${fyStart}–${String((fyStart + 1) % 100).padStart(2, "0")} (Annual)`,
      defaultDueDate: `${fyStart}-04-30`,
    };
  }
  const month = Number(today.split("-")[1] ?? 4);
  const isFirstHalf = month >= 4 && month <= 9;
  if (isFirstHalf) {
    return {
      key: `FY${fyShort}-H1`,
      label: `FY ${fyStart}–${String((fyStart + 1) % 100).padStart(2, "0")} · H1 (Apr–Sep)`,
      defaultDueDate: `${fyStart}-04-30`,
    };
  }
  return {
    key: `FY${fyShort}-H2`,
    label: `FY ${fyStart}–${String((fyStart + 1) % 100).padStart(2, "0")} · H2 (Oct–Mar)`,
    defaultDueDate: `${fyStart}-10-15`,
  };
}

function diffDays(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function safeHttpUrl(url: string | null | undefined): string | null {
  const raw = (url ?? "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function normalizePaidCycles(raw: unknown): Record<string, HouseTaxPaidRecord> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, HouseTaxPaidRecord> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const rec = v as Record<string, unknown>;
    const paidOn = typeof rec["paid_on"] === "string" ? rec["paid_on"] : "";
    if (!paidOn) continue;
    result[k] = {
      paid_on: paidOn,
      amount: typeof rec["amount"] === "number" && Number.isFinite(rec["amount"]) ? rec["amount"] : null,
      reference: typeof rec["reference"] === "string" && rec["reference"].trim() ? rec["reference"].trim() : null,
    };
  }
  return result;
}

export function evaluateHouseTaxReminder(
  flat: FlatHouseTaxInput,
  today = societyDate(),
): HouseTaxStatus {
  const cycle: HouseTaxCycle = flat.house_tax_cycle === "annual" ? "annual" : "half-yearly";
  const period = currentHouseTaxPeriod(today, cycle);
  const rawDue = typeof flat.house_tax_due_date === "string" ? flat.house_tax_due_date.trim() : "";
  const dueDate = ISO_DATE_RE.test(rawDue) ? rawDue : period.defaultDueDate;
  const rawRemind = Number(flat.house_tax_remind_days ?? 15);
  const remindDays = Number.isFinite(rawRemind) ? Math.max(1, Math.min(90, Math.round(rawRemind))) : 15;
  const paidCycles = normalizePaidCycles(flat.house_tax_paid_cycles);
  const paidRecord = paidCycles[period.key] ?? null;
  const daysLeft = diffDays(today, dueDate);

  const state: HouseTaxStatus["state"] = paidRecord
    ? "paid"
    : daysLeft < 0
      ? "overdue"
      : daysLeft <= remindDays
        ? "due-soon"
        : "upcoming";

  const amountVal = Number(flat.house_tax_amount);
  return {
    periodKey: period.key,
    periodLabel: period.label,
    cycle,
    dueDate,
    remindDays,
    amount: Number.isFinite(amountVal) && amountVal > 0 ? amountVal : null,
    taxNumber: typeof flat.house_tax_number === "string" && flat.house_tax_number.trim() ? flat.house_tax_number.trim() : null,
    portalUrl: safeHttpUrl(flat.house_tax_portal_url),
    paidRecord,
    daysLeft,
    state,
    shouldRemind: state === "overdue" || state === "due-soon",
  };
}

export type SocietyHouseTaxFlat = FlatHouseTaxInput & {
  resident_name?: string | null;
  mobile?: string | null;
  resident_user_id?: string | null;
};

export type SocietyHouseTaxRow = {
  flatId: string;
  flatNumber: string;
  residentName: string;
  mobile: string;
  residentUserId: string | null;
  status: HouseTaxStatus;
};

export type SocietyHouseTaxSummary = {
  rows: SocietyHouseTaxRow[];
  counts: {
    total: number;
    paid: number;
    unpaid: number;
    overdue: number;
    dueSoon: number;
  };
};

export function summarizeSocietyHouseTax(
  flats: SocietyHouseTaxFlat[],
  today = societyDate(),
): SocietyHouseTaxSummary {
  const rows: SocietyHouseTaxRow[] = [...flats]
    .sort((a, b) => String(a.flat_number ?? "").localeCompare(String(b.flat_number ?? "")))
    .map((f) => ({
      flatId: f.id,
      flatNumber: String(f.flat_number ?? "").trim() || "—",
      residentName: String(f.resident_name ?? "").trim() || "Owner",
      mobile: String(f.mobile ?? "").trim(),
      residentUserId: typeof f.resident_user_id === "string" && f.resident_user_id ? f.resident_user_id : null,
      status: evaluateHouseTaxReminder(f, today),
    }));

  let paid = 0;
  let overdue = 0;
  let dueSoon = 0;
  for (const r of rows) {
    if (r.status.state === "paid") paid += 1;
    else {
      if (r.status.state === "overdue") overdue += 1;
      if (r.status.state === "due-soon") dueSoon += 1;
    }
  }

  return {
    rows,
    counts: {
      total: rows.length,
      paid,
      unpaid: rows.length - paid,
      overdue,
      dueSoon,
    },
  };
}

export function whatsappHouseTaxReminderUrl(opts: {
  phone: string | null | undefined;
  flatNumber: string;
  residentName?: string;
  periodLabel: string;
  taxNumber?: string | null;
  dueDate: string;
  societyName?: string | null;
}): string | null {
  const digits = (opts.phone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const full = digits.length === 10 ? `91${digits}` : digits;
  const greeting = opts.residentName ? `Hi ${opts.residentName},` : "Hello,";
  const ptinNote = opts.taxNumber ? ` (PTIN: ${opts.taxNumber})` : "";
  const society = opts.societyName?.trim() || "your society";
  const text = `${greeting} gentle house tax reminder from ${society}: municipal property tax for Flat ${opts.flatNumber}${ptinNote} (${opts.periodLabel}, due ${opts.dueDate}) is pending. Please pay and update status in SadanCloud.`;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function houseTaxStatusCsv(rows: SocietyHouseTaxRow[], societyName?: string | null): string {
  const header = societyName?.trim() ? `${societyName.trim()} — House Tax Status` : "House Tax Status";
  const lines: unknown[][] = [
    [header],
    [],
    ["Flat", "Owner", "Mobile", "PTIN / House Tax No.", "Cycle", "Due Date", "Status", "Paid On", "Amount (INR)", "Reference"],
    ...rows.map((r) => [
      r.flatNumber,
      r.residentName,
      r.mobile,
      r.status.taxNumber ?? "",
      r.status.periodLabel,
      r.status.dueDate,
      r.status.state === "paid" ? "Paid" : r.status.state === "overdue" ? "Overdue" : "Not Paid",
      r.status.paidRecord?.paid_on ?? "",
      r.status.paidRecord?.amount ?? r.status.amount ?? "",
      r.status.paidRecord?.reference ?? "",
    ]),
  ];
  return "\uFEFF" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
}
