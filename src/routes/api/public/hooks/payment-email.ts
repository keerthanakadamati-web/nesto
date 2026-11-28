import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/public/hooks/payment-email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyHookToken, ownerEmail, sendGmail, inr, societyNameForFlat } = await import("@/lib/email-hooks.server");
        const { adminFsCreateDoc, adminFsGetDoc, adminFsListCollection, adminFsPatchDoc } = await import("@/integrations/firebase/admin-rest.server");
        if (!(await verifyHookToken(request))) return new Response("Unauthorized", { status: 401 });
        const parsed = z.object({ payment_id: z.string().min(1) }).safeParse(await request.json().catch(() => ({})));
        if (!parsed.success) return Response.json({ error: "Invalid payment" }, { status: 400 });

        const body = parsed.data;
        let settingsData = await adminFsGetDoc("society_settings/current");
        if (!settingsData) {
          const all = await adminFsListCollection("society_settings");
          settingsData = all[0] ?? null;
          if (!settingsData) return Response.json({ error: "Notification settings unavailable" }, { status: 500 });
        }
        if (!settingsData["payment_notifications"]) return Response.json({ skipped: "payment notifications disabled" });

        const claimed = await adminFsCreateDoc("payment_emails", body.payment_id, {
          payment_id: body.payment_id,
          email_status: "sending",
          created_at: new Date().toISOString(),
        });
        if (!claimed) return Response.json({ skipped: "already handled" });

        const p = await adminFsGetDoc(`payments/${body.payment_id}`);
        const flatId = p && typeof p["flat_id"] === "string" ? p["flat_id"] : "";
        const f = flatId ? await adminFsGetDoc(`flats/${flatId}`) : null;
        const residentUserId = f && typeof f["resident_user_id"] === "string" ? f["resident_user_id"] : null;
        const to = await ownerEmail(residentUserId);

        let err: string | null;
        if (!p || p["status"] !== "confirmed") err = "Payment not confirmed";
        else if (!f) err = "Flat not found";
        else if (!to) err = "No owner login email linked to this flat";
        else {
          const socName = await societyNameForFlat(flatId);
          const flatNo = String(f["flat_number"] ?? "");
          const residentName = String(f["resident_name"] ?? "");
          const amount = Number(p["amount"] ?? 0);
          const outstanding = Number(f["outstanding"] ?? 0);
          err = await sendGmail(
            to,
            `SadanCloud – ${socName}: Payment received — Flat ${flatNo} — ${inr(amount)}`,
            [
              `Dear ${residentName},`,
              "",
              "Thank you. We have received your maintenance payment.",
              "",
              `Flat number: ${flatNo}`,
              `Amount: ${inr(amount)}`,
              `Payment method: ${p["method"] === "upi" ? "UPI" : "Cash"}`,
              `Payment date: ${String(p["paid_on"] ?? "")}`,
              `Month covered: ${String(p["month_covered"] ?? "")}`,
              `Receipt number: ${String(p["receipt_no"] ?? "")}`,
              `Amount still due: ${inr(outstanding)}`,
              "",
              "You can download your receipt after signing in to SadanCloud.",
              "",
              `${socName} Committee`,
            ].join("\n"),
            socName,
          );
        }
        await adminFsPatchDoc(`payment_emails/${body.payment_id}`, {
          email_status: err === null ? "sent" : "failed",
          email_error: err,
          email_to: to,
          email_sent_at: err === null ? new Date().toISOString() : null,
        });
        return Response.json({ sent: err === null });
      },
    },
  },
});
