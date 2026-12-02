import { societyDate } from "@/lib/accounting-date";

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
