import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/public/hooks/complaint-email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { verifyHookToken, sendGmail, ownerEmail, societyNameForFlat } = await import("@/lib/email-hooks.server");
        const { adminFsGetDoc, adminFsListCollection, adminFsPatchDoc } = await import("@/integrations/firebase/admin-rest.server");
        if (!(await verifyHookToken(request))) return new Response("Unauthorized", { status: 401 });
        const input = z.object({ notification_id: z.string().min(1) }).safeParse(await request.json().catch(() => null));
        if (!input.success) return Response.json({ error: "Invalid notification" }, { status: 400 });

        const notif = await adminFsGetDoc(`complaint_notifications/${input.data.notification_id}`);
        if (!notif || notif["email_status"] !== "queued") return Response.json({ skipped: "Already handled" });
        await adminFsPatchDoc(`complaint_notifications/${input.data.notification_id}`, { email_status: "sending" });

        const eventId = typeof notif["event_id"] === "string" ? notif["event_id"] : "";
        const recipientId = typeof notif["recipient_id"] === "string" ? notif["recipient_id"] : "";
        const message = String(notif["message"] ?? "");

        const eventData = eventId ? await adminFsGetDoc(`complaint_events/${eventId}`) : null;
        const complaintId = eventData && typeof eventData["complaint_id"] === "string" ? eventData["complaint_id"] : "";
        const complaintData = complaintId ? await adminFsGetDoc(`complaints/${complaintId}`) : null;

        const allRoles = recipientId ? await adminFsListCollection("user_roles") : [];
        const roles = allRoles
          .filter((r) => r["id"] === recipientId || r["user_id"] === recipientId)
          .map((r) => String(r["role"] ?? ""));

        const to = recipientId ? await ownerEmail(recipientId) : null;
        let error: string | null = null;
        if (!eventData || !complaintData) error = "Complaint notification details unavailable";
        else if (roles.some((r) => r === "treasurer")) error = "Recipient no longer has complaint access";
        else if (!to) error = "No registered email for this account";
        else {
          const flatId = typeof complaintData["flat_id"] === "string" ? complaintData["flat_id"] : "";
          const flatData = flatId ? await adminFsGetDoc(`flats/${flatId}`) : null;
          const socName = !flatData ? "Apartment Society" : await societyNameForFlat(flatId);
          error = !flatData
            ? "Flat details unavailable"
            : await sendGmail(
                to,
                `SadanCloud – ${socName}: ${message}`,
                [
                  socName.toUpperCase(),
                  "",
                  message,
                  `Flat: ${String(flatData["flat_number"] ?? "")}`,
                  `Status: ${String(complaintData["status"] ?? "")}`,
                  typeof eventData["comment"] === "string" ? eventData["comment"] : "",
                  typeof complaintData["resolution_details"] === "string" ? complaintData["resolution_details"] : "",
                  "",
                  "Sign in to SadanCloud to view the complaint and its history.",
                ]
                  .filter(Boolean)
                  .join("\n"),
                socName,
              );
        }

        try {
          await adminFsPatchDoc(`complaint_notifications/${input.data.notification_id}`, {
            email_status: error ? "failed" : "accepted",
            email_error: error,
            email_accepted_at: error ? null : new Date().toISOString(),
          });
        } catch {
          return Response.json({ error: "Could not record email outcome" }, { status: 500 });
        }
        return Response.json({ accepted: error === null });
      },
    },
  },
});
