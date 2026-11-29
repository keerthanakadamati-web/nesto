export function rupees(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

export function shortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function currentMonthLabel(): string {
  return new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export const STATUS_LABEL: Record<string, string> = {
  paid: "Paid",
  partial: "Partially Paid",
  outstanding: "Outstanding",
};

/** Indian financial year: April 1 – March 31. Returns the starting year. */
export function fyStartOf(date: Date = new Date(), startMonth = 4): number {
  return date.getMonth() >= startMonth - 1 ? date.getFullYear() : date.getFullYear() - 1;
}

export function fyLabel(start: number): string {
  return `FY ${start}–${String((start + 1) % 100).padStart(2, "0")}`;
}

/** The 12 months of a financial year as "YYYY-MM", April first. */
export function fyMonths(start: number, startMonth = 4): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = ((startMonth - 1 + i) % 12) + 1;
    const y = startMonth - 1 + i < 12 ? start : start + 1;
    return `${y}-${String(m).padStart(2, "0")}`;
  });
}

export function fyRange(start: number, startMonth = 4) {
  const month = String(startMonth).padStart(2, "0");
  return { from: `${start}-${month}-01`, to: `${start + 1}-${month}-01` };
}

export function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

/** Normalizes concatenated society names like "LABANYAENCLAVE" or "LabanyaEnclave" into spaced words. */
export function formatSocietyName(name: string | null | undefined, fallback = "Your apartment"): string {
  const raw = (name ?? "").trim();
  if (!raw) return fallback;
  return raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/(labanya)(enclave)/gi, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

function whatsappDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.length === 10 ? `91${digits}` : digits;
}

export function whatsappDueReminderUrl(
  phone: string | null | undefined,
  opts: { flatNumber: string; residentName?: string; monthLabel: string; amount: number; societyName: string },
): string | null {
  const digits = whatsappDigits(phone);
  if (!digits) return null;
  const greeting = opts.residentName ? `Hi ${opts.residentName},` : "Hello,";
  const text = `${greeting} gentle reminder from ${opts.societyName}: maintenance of ${rupees(opts.amount)} for Flat ${opts.flatNumber} (${opts.monthLabel}) is pending. Please pay and share the receipt on SadanCloud.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function whatsappBulkReminderText(opts: {
  societyName: string;
  monthLabel: string;
  pendingFlats: { flatNumber: string; amount: number }[];
}): string {
  const total = opts.pendingFlats.reduce((sum, f) => sum + f.amount, 0);
  const lines = opts.pendingFlats.map((f) => `• Flat ${f.flatNumber}: ${rupees(f.amount)}`);
  return [
    `${opts.societyName} — Maintenance Reminder (${opts.monthLabel})`,
    "",
    "Pending flats:",
    ...lines,
    "",
    `Total pending: ${rupees(total)}`,
    "Please pay and upload your receipt on SadanCloud.",
  ].join("\n");
}
