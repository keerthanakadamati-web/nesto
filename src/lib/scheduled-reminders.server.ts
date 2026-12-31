import { defineTask } from "nitro/task";
import { adminFsCreateDoc, adminFsGetDoc, adminFsListCollection } from "@/integrations/firebase/admin-rest.server";
import { evaluateMaintenanceReminderWindow } from "@/lib/reminder-window";
import { planSocietyDailyReminders } from "@/lib/scheduled-reminders";
import { runScheduledChatAudioCleanup } from "@/lib/chat-cleanup.server";
import { runScheduledSecurityMonitor } from "@/lib/scheduled-security.server";
import { listEnabledPushSubscriptions, sendPushToUsers } from "@/lib/web-push.server";

/**
 * Runs on Cloudflare Cron Trigger to dispatch daily maintenance and house-tax Web Push alerts
 * automatically once each enabled society passes its configured start day and local reminder_time.
 */
export async function runScheduledDailyReminders(now = new Date()) {
  if (!process.env["VAPID_SEED"] || !(process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] || process.env["GOOGLE_SERVICE_ACCOUNT_JSON"])) {
    return { skipped: "missing server push or Firebase credentials" };
  }

  const rawSocieties = await adminFsListCollection("societies").catch(() => []);
  const targets = new Map<string, { id: string; slug: string | null }>();
  for (const s of rawSocieties) {
    const id = String(s["id"] ?? "").trim();
    if (!id) continue;
    const slug = typeof s["slug"] === "string" && s["slug"].trim() ? s["slug"].trim() : null;
    targets.set(id, { id, slug });
  }
  if (!targets.has("s1")) {
    targets.set("s1", { id: "s1", slug: null });
  }

  const activeSocieties: Array<{ id: string; slug: string | null; settings: Record<string, unknown>; today: string }> = [];
  for (const soc of targets.values()) {
    const settings =
      (await adminFsGetDoc(`societies/${soc.id}/settings/current`).catch(() => null)) ??
      (soc.id === "s1" ? await adminFsGetDoc("society_settings/current").catch(() => null) : null);
    if (!settings || settings["reminders_enabled"] !== true) continue;
    const remWin = evaluateMaintenanceReminderWindow(settings, now);
    if (!remWin.isActive) continue;
    const existingRun = await adminFsGetDoc(`reminder_runs/${soc.id}__${remWin.today}`).catch(() => null);
    if (existingRun && existingRun["status"] === "completed") continue;
    activeSocieties.push({ id: soc.id, slug: soc.slug, settings, today: remWin.today });
  }

  if (activeSocieties.length === 0) {
    return { processedSocieties: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const [rootFlats, rootPayments, rootRates, rootBills, enabledSubs] = await Promise.all([
    adminFsListCollection("flats").catch(() => []),
    adminFsListCollection("payments").catch(() => []),
    adminFsListCollection("maintenance_rates").catch(() => []),
    adminFsListCollection("maintenance_bills").catch(() => []),
    listEnabledPushSubscriptions().catch(() => []),
  ]);

  let totalSent = 0;
  let totalSkipped = 0;
  let totalFailed = 0;

  for (const soc of activeSocieties) {
    const startedAt = new Date().toISOString();
    const [subFlats, subPayments, subRates, subBills] = await Promise.all([
      adminFsListCollection(`societies/${soc.id}/flats`).catch(() => []),
      adminFsListCollection(`societies/${soc.id}/payments`).catch(() => []),
      adminFsListCollection(`societies/${soc.id}/maintenance_rates`).catch(() => []),
      adminFsListCollection(`societies/${soc.id}/maintenance_bills`).catch(() => []),
    ]);

    const plan = planSocietyDailyReminders({
      societyId: soc.id,
      societySlug: soc.slug,
      settings: soc.settings,
      rootFlats,
      subFlats,
      rootPayments,
      subPayments,
      rootRates,
      subRates,
      rootBills,
      subBills,
      now,
    });

    if (!plan.active) continue;

    let socSent = 0;
    let socSkipped = 0;
    let socFailed = 0;
    for (const rem of plan.reminders) {
      const res = await sendPushToUsers(
        rem.userIds,
        { title: rem.title, body: rem.body, url: rem.url },
        { eventType: rem.eventType, eventId: rem.eventId },
        enabledSubs,
      );
      socSent += res.accepted;
      socSkipped += res.skipped;
      socFailed += res.failed;
    }

    totalSent += socSent;
    totalSkipped += socSkipped;
    totalFailed += socFailed;

    await adminFsCreateDoc("reminder_runs", `${soc.id}__${soc.today}`, {
      society_id: soc.id,
      run_date: soc.today,
      status: "completed",
      sent: socSent,
      skipped: socSkipped,
      failed: socFailed,
      reminders_count: plan.reminders.length,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
    }).catch(() => undefined);
  }

  return {
    processedSocieties: activeSocieties.length,
    sent: totalSent,
    skipped: totalSkipped,
    failed: totalFailed,
  };
}

export default defineTask({
  meta: {
    name: "reminders:daily",
    description: "Send scheduled maintenance and house-tax Web Push reminders for active societies.",
  },
  async run() {
    const [reminders, security, chatCleanup] = await Promise.allSettled([
      runScheduledDailyReminders(),
      runScheduledSecurityMonitor(),
      runScheduledChatAudioCleanup(),
    ]);
    return {
      result: {
        reminders: reminders.status === "fulfilled" ? reminders.value : { error: String(reminders.reason) },
        security: security.status === "fulfilled" ? security.value : { error: String(security.reason) },
        chatCleanup: chatCleanup.status === "fulfilled" ? chatCleanup.value : { error: String(chatCleanup.reason) },
      },
    };
  },
});
