import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/public/hooks/reminder-emails")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyHookToken, ownerEmail, sendGmail, inr, societyNameForFlat } = await import("@/lib/email-hooks.server");
        const { adminFsGetDoc, adminFsListCollection, adminFsPatchDoc } = await import("@/integrations/firebase/admin-rest.server");
        if (!(await verifyHookToken(request))) return new Response("Unauthorized", { status: 401 });
        const body = z.object({
          run_id: z.string().min(1).optional(),
          scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          cursor: z.string().optional(),
          limit: z.number().int().min(1).max(200).optional(),
        }).safeParse(await request.json().catch(() => ({})));
        if (!body.success) return Response.json({ error: "Invalid reminder request" }, { status: 400 });

        let settings = await adminFsGetDoc("society_settings/current");
        if (!settings) {
          const all = await adminFsListCollection("society_settings");
          settings = all[0] ?? null;
          if (!settings) return Response.json({ error: "Reminder settings unavailable" }, { status: 500 });
        }
        const tz = typeof settings["reminder_timezone"] === "string" ? settings["reminder_timezone"] : "Asia/Kolkata";
        const local = new Intl.DateTimeFormat("en-CA", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).formatToParts(new Date());
        const part = (key: string) => local.find((p) => p.type === key)?.value ?? "";
        const today = `${part("year")}-${part("month")}-${part("day")}`;
        const runId = body.data.run_id;
        const finish = async (status: string, sent: number, failed: number, error: string | null = null) => {
          if (!runId) return;
          const run = await adminFsGetDoc(`reminder_runs/${runId}`);
          if (run && run["run_date"] === (body.data.scheduled_date ?? today)) {
            await adminFsPatchDoc(`reminder_runs/${runId}`, { status, sent, failed, error, finished_at: new Date().toISOString() });
          }
        };

        const remindersEnabled = Boolean(settings["reminders_enabled"]);
        const startDay = Number(settings["reminder_start_day"] ?? 1);
        const reminderTime = String(settings["reminder_time"] ?? "09:00").slice(0, 5);
        if (!remindersEnabled || Number(part("day")) < startDay || `${part("hour")}:${part("minute")}` < reminderTime || (body.data.scheduled_date && body.data.scheduled_date !== today)) {
          await finish("skipped", 0, 0, "Disabled or outside the saved reminder window");
          return Response.json({ skipped: "outside reminder window" });
        }

        const allReminders = await adminFsListCollection("maintenance_reminders");
        const batchSize = body.data.limit ?? 50;
        const cursor = body.data.cursor ?? "";
        const eligible = allReminders
          .filter((r) => r["reminder_date"] === today && r["email_status"] == null)
          .map((r) => ({ id: String(r["id"] ?? ""), flat_id: String(r["flat_id"] ?? "") }))
          .sort((a, b) => a.id.localeCompare(b.id))
          .filter((r) => !cursor || r.id > cursor);
        const claimed = eligible.slice(0, batchSize);
        const hasMore = eligible.length > batchSize;
        const nextCursor = hasMore ? claimed[claimed.length - 1]?.id ?? null : null;

        for (const r of claimed) {
          await adminFsPatchDoc(`maintenance_reminders/${r.id}`, { email_status: "sending" });
        }

        let sent = 0;
        let failed = 0;
        for (const r of claimed) {
          const a = r.flat_id ? await adminFsGetDoc(`flats/${r.flat_id}`) : null;
          const residentUserId = a && typeof a["resident_user_id"] === "string" ? a["resident_user_id"] : null;
          const to = await ownerEmail(residentUserId);
          let err: string | null;
          const outstanding = Number(a?.["outstanding"] ?? 0);
          if (!a) err = "Flat not found";
          else if (outstanding <= 0) err = "Already paid — no email needed";
          else if (!to) err = "No owner login email linked to this flat";
          else {
            const socName = await societyNameForFlat(r.flat_id);
            const flatNo = String(a["flat_number"] ?? "");
            const residentName = String(a["resident_name"] ?? "");
            const upiId = typeof settings["upi_id"] === "string" ? settings["upi_id"] : "";
            const payeeName = typeof settings["payee_name"] === "string" ? settings["payee_name"] : "";
            const mailBody = [
              `Dear ${residentName},`,
              "",
              `This is a reminder that maintenance for Flat ${flatNo} is due.`,
              "",
              `Flat number: ${flatNo}`,
              `Owner name: ${residentName}`,
              `This month's maintenance: ${inr(Number(a["current_month_amount"] ?? 0))}`,
              `Previous outstanding: ${inr(Number(a["previous_outstanding"] ?? 0))}`,
              `Total amount due: ${inr(outstanding)}`,
              "",
              "How to pay:",
              "- Sign in to SadanCloud and tap \"Pay Maintenance\" to pay by UPI" +
                (upiId ? ` (UPI ID: ${upiId}, ${payeeName})` : "") + ".",
              "- Or pay cash to the committee and collect your receipt.",
              "",
              "If you have already paid, please ignore this email.",
              "",
              `${socName} Committee`,
            ].join("\n");
            err = await sendGmail(to, `SadanCloud – ${socName}: Maintenance due for Flat ${flatNo} — ${inr(outstanding)}`, mailBody, socName);
          }
          const skipped = err === "Already paid — no email needed";
          await adminFsPatchDoc(`maintenance_reminders/${r.id}`, {
            email_status: err === null ? "sent" : skipped ? "skipped" : "failed",
            email_error: err,
            email_to: to,
            email_sent_at: err === null ? new Date().toISOString() : null,
          });
          if (err === null) sent++;
          else if (!skipped) failed++;
        }
        await finish(failed ? "failed" : sent ? "completed" : "skipped", sent, failed, failed ? "One or more reminder emails failed. Check the recorded email errors." : null);
        return Response.json({ sent, failed, processed: claimed.length, nextCursor, hasMore });
      },
    },
  },
});
