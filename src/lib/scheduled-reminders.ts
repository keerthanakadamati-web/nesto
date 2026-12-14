import { rateForMonth, type MaintenanceBill, type MaintenanceRate } from "@/lib/billing-config";
import { monthName, rupees } from "@/lib/format";
import { evaluateHouseTaxReminder, normalizePaidCycles } from "@/lib/house-tax";
import { maintenanceStatement, type BillingPayment } from "@/lib/maintenance";
import { evaluateMaintenanceReminderWindow } from "@/lib/reminder-window";
import { belongsToSociety } from "@/lib/society-scope";

export type PlannedPushReminder = {
  eventType: "maintenance_reminder" | "house_tax_reminder";
  eventId: string;
  userIds: string[];
  title: string;
  body: string;
  url: string;
};

export type SocietyReminderPlan = {
  active: boolean;
  today: string;
  month: string;
  reminders: PlannedPushReminder[];
};

function mergeById(
  rootDocs: Array<Record<string, unknown>>,
  subDocs: Array<Record<string, unknown>>,
  societyId: string,
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const d of rootDocs) {
    if (belongsToSociety(d["society_id"], societyId)) {
      byId.set(String(d["id"] ?? ""), d);
    }
  }
  for (const d of subDocs) {
    const sid = d["society_id"];
    if (sid === undefined || sid === null || sid === "" || belongsToSociety(sid, societyId)) {
      byId.set(String(d["id"] ?? ""), d);
    }
  }
  return Array.from(byId.values());
}

/** Pure planner for daily maintenance and house-tax Web Push reminders for one society. */
export function planSocietyDailyReminders(input: {
  societyId: string;
  societySlug?: string | null;
  settings: Record<string, unknown> | null;
  rootFlats: Array<Record<string, unknown>>;
  subFlats: Array<Record<string, unknown>>;
  rootPayments: Array<Record<string, unknown>>;
  subPayments: Array<Record<string, unknown>>;
  rootRates: Array<Record<string, unknown>>;
  subRates: Array<Record<string, unknown>>;
  rootBills: Array<Record<string, unknown>>;
  subBills: Array<Record<string, unknown>>;
  now?: Date;
}): SocietyReminderPlan {
  const remWin = evaluateMaintenanceReminderWindow(input.settings, input.now);
  const explicitlyEnabled = input.settings?.["reminders_enabled"] === true;
  if (!explicitlyEnabled || !remWin.isActive) {
    return { active: false, today: remWin.today, month: remWin.month, reminders: [] };
  }

  const slug = typeof input.societySlug === "string" ? input.societySlug.trim().replace(/^\/+|\/+$/g, "") : "";
  const scopedPath = (p: string) => (slug ? `/${slug}${p}` : p);

  const flats = mergeById(input.rootFlats, input.subFlats, input.societyId);
  const payments: BillingPayment[] = mergeById(input.rootPayments, input.subPayments, input.societyId).map((p) => ({
    flat_id: String(p["flat_id"] ?? ""),
    amount: Number(p["amount"] ?? 0),
    paid_on: String(p["paid_on"] ?? ""),
    status: String(p["status"] ?? "pending"),
  }));

  const rates: MaintenanceRate[] = mergeById(input.rootRates, input.subRates, input.societyId)
    .map((r) => ({
      effective_month: String(r["effective_month"] ?? ""),
      monthly_amount: Number(r["monthly_amount"] ?? 0),
      due_day: Number(r["due_day"] ?? 1),
      fy_start_month: Number(r["fy_start_month"] ?? 4),
    }))
    .filter((r) => r.effective_month.length >= 7 && r.monthly_amount > 0)
    .sort((a, b) => a.effective_month.localeCompare(b.effective_month));

  if (rates.length === 0 && input.settings && Number(input.settings["monthly_amount"] ?? 0) > 0) {
    rates.push({
      effective_month: "1900-01-01",
      monthly_amount: Number(input.settings["monthly_amount"]),
      due_day: Number(input.settings["due_day"] ?? 10),
      fy_start_month: Number(input.settings["fy_start_month"] ?? 4),
    });
  }

  const bills: MaintenanceBill[] = mergeById(input.rootBills, input.subBills, input.societyId).map((b) => ({
    flat_id: String(b["flat_id"] ?? ""),
    bill_month: String(b["bill_month"] ?? ""),
    amount: Number(b["amount"] ?? 0),
    due_date: String(b["due_date"] ?? ""),
  }));

  // Ensure rateForMonth stays imported / consistent if zero rates remain
  void rateForMonth(rates, remWin.month);

  const reminders: PlannedPushReminder[] = [];
  for (const f of flats) {
    const flatId = String(f["id"] ?? "");
    if (!flatId) continue;
    const flatNumber = String(f["flat_number"] ?? "").trim();
    const residentUid = typeof f["resident_user_id"] === "string" && f["resident_user_id"].trim() ? f["resident_user_id"].trim() : null;
    const tenantUid =
      f["occupancy"] === "rented" && typeof f["tenant_user_id"] === "string" && f["tenant_user_id"].trim()
        ? f["tenant_user_id"].trim()
        : null;
    const maintRecipients = Array.from(new Set([residentUid, tenantUid].filter((u): u is string => Boolean(u))));

    if (maintRecipients.length > 0) {
      const billingStart =
        typeof f["billing_start"] === "string" && f["billing_start"].trim()
          ? f["billing_start"].trim()
          : `${remWin.month}-01`;
      const flatPayments = payments.filter((p) => p.flat_id === flatId);
      const stmt = maintenanceStatement({ id: flatId, billing_start: billingStart }, flatPayments, remWin.month, rates, bills);
      if (stmt.outstanding > 0) {
        reminders.push({
          eventType: "maintenance_reminder",
          eventId: `${flatId}-${remWin.today}`,
          userIds: maintRecipients,
          title: "Maintenance reminder",
          body: `Flat ${flatNumber || "—"} · ${rupees(stmt.outstanding)} due for ${monthName(remWin.month)}`,
          url: scopedPath("/my-maintenance"),
        });
      }
    }

    if (residentUid) {
      const ht = evaluateHouseTaxReminder(
        {
          id: flatId,
          flat_number: flatNumber,
          house_tax_number: typeof f["house_tax_number"] === "string" ? f["house_tax_number"] : null,
          house_tax_cycle: typeof f["house_tax_cycle"] === "string" ? f["house_tax_cycle"] : null,
          house_tax_amount: typeof f["house_tax_amount"] === "number" ? f["house_tax_amount"] : null,
          house_tax_due_date: typeof f["house_tax_due_date"] === "string" ? f["house_tax_due_date"] : null,
          house_tax_remind_days: typeof f["house_tax_remind_days"] === "number" ? f["house_tax_remind_days"] : null,
          house_tax_paid_cycles: normalizePaidCycles(f["house_tax_paid_cycles"]),
        },
        remWin.today,
      );
      if (ht.shouldRemind) {
        const when =
          ht.state === "overdue"
            ? `overdue by ${Math.abs(ht.daysLeft)} day${Math.abs(ht.daysLeft) === 1 ? "" : "s"}`
            : ht.daysLeft === 0
              ? "due today"
              : `due in ${ht.daysLeft} day${ht.daysLeft === 1 ? "" : "s"}`;
        reminders.push({
          eventType: "house_tax_reminder",
          eventId: `${flatId}-${ht.periodKey}-${remWin.today}`,
          userIds: [residentUid],
          title: "House tax reminder",
          body: `Flat ${flatNumber || "—"} · ${ht.periodLabel} (${when})`,
          url: scopedPath("/my-flat"),
        });
      }
    }
  }

  return { active: true, today: remWin.today, month: remWin.month, reminders };
}
