import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hooks/reminder-emails")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyHookToken, ownerEmail, sendGmail, inr } = await import("@/lib/email-hooks.server");
        if (!(await verifyHookToken(request))) return new Response("Unauthorized", { status: 401 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

        // Claim today's unsent reminders atomically so no flat is emailed twice.
        const { data: claimed, error } = await supabaseAdmin
          .from("maintenance_reminders")
          .update({ email_status: "sending" })
          .eq("reminder_date", today)
          .is("email_status", null)
          .select("id, flat_id");
        if (error) return Response.json({ error: error.message }, { status: 500 });

        const { data: settings } = await supabaseAdmin.from("society_settings").select("upi_id, payee_name").maybeSingle();
        let sent = 0, failed = 0;
        for (const r of claimed ?? []) {
          const { data: a } = await supabaseAdmin
            .from("flat_accounts")
            .select("flat_number, resident_name, resident_user_id, current_month_amount, previous_outstanding, outstanding")
            .eq("id", r.flat_id)
            .maybeSingle();
          const to = a ? await ownerEmail(a.resident_user_id) : null;
          let err: string | null;
          if (!a) err = "Flat not found";
          else if (Number(a.outstanding ?? 0) <= 0) err = "Already paid — no email needed";
          else if (!to) err = "No owner login email linked to this flat";
          else {
            const body = [
              `Dear ${a.resident_name},`,
              "",
              `This is a reminder that maintenance for Flat ${a.flat_number} is due.`,
              "",
              `Flat number: ${a.flat_number}`,
              `Owner name: ${a.resident_name}`,
              `This month's maintenance: ${inr(a.current_month_amount)}`,
              `Previous outstanding: ${inr(a.previous_outstanding)}`,
              `Total amount due: ${inr(a.outstanding)}`,
              "",
              "How to pay:",
              "- Sign in to Labanya Enclave Accounts and tap \"Pay Maintenance\" to pay by UPI" +
                (settings?.upi_id ? ` (UPI ID: ${settings.upi_id}, ${settings.payee_name})` : "") + ".",
              "- Or pay cash to the committee and collect your receipt.",
              "",
              "If you have already paid, please ignore this email.",
              "",
              "Labanya Enclave Committee",
            ].join("\n");
            err = await sendGmail(to, `Maintenance due for Flat ${a.flat_number} — ${inr(a.outstanding)}`, body);
          }
          const skipped = err === "Already paid — no email needed";
          await supabaseAdmin
            .from("maintenance_reminders")
            .update({
              email_status: err === null ? "sent" : skipped ? "skipped" : "failed",
              email_error: err,
              email_to: to,
              email_sent_at: err === null ? new Date().toISOString() : null,
            })
            .eq("id", r.id);
          if (err === null) sent++; else failed++;
        }
        return Response.json({ sent, failed });
      },
    },
  },
});
