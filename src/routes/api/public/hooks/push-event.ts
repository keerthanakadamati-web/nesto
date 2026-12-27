import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { adminFsGetDoc, adminFsListCollection } from "@/integrations/firebase/admin-rest.server";
import { verifyHookToken } from "@/lib/email-hooks.server";
import { sendPushToUsers } from "@/lib/web-push.server";

const eventSchema = z.object({
  event_type: z.enum([
    "approval_needed",
    "payment_submitted",
    "payment_confirmed",
    "poll_opened",
    "announcement_published",
    "complaint_updated",
    "maintenance_reminder",
    "flat_registration_submitted",
  ]),
  event_id: z.string().min(1),
});

export const Route = createFileRoute("/api/public/hooks/push-event")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await verifyHookToken(request))) return new Response("Unauthorized", { status: 401 });
        const parsed = eventSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return Response.json({ error: "Invalid event" }, { status: 400 });

        const { event_type, event_id } = parsed.data;
        const { belongsToSociety, extractRole } = await import("@/lib/society-scope");
        const usersByRoles = async (roles: string[], societyId?: string | null) => {
          const allRoles = await adminFsListCollection("user_roles");
          const allowed = new Set(roles);
          return allRoles
            .filter((d) => allowed.has(extractRole(d)) && (!societyId || belongsToSociety(d["society_id"], societyId)))
            .map((d) => String(d["user_id"] ?? d["id"] ?? ""));
        };

        if (event_type === "approval_needed") {
          const prop = await adminFsGetDoc(`change_proposals/${event_id}`);
          if (!prop || prop["status"] !== "pending") return Response.json({ skipped: "not pending" });
          const soc = typeof prop["society_id"] === "string" ? prop["society_id"] : null;
          const mod = String(prop["module"] ?? "");
          const action = String(prop["action"] ?? "");
          const roles =
            mod === "payments"
              ? ["treasurer", "admin"]
              : mod === "expenses" || mod === "complaints"
                ? ["president", "secretary"]
                : ["president"];
          const title = action === "delete" ? "Deletion awaiting approval" : "Change awaiting approval";
          const body = `A ${mod.replace("_", " ")} ${action} proposal needs your decision.`;
          return Response.json(await sendPushToUsers(await usersByRoles(roles, soc), { title, body, url: "/approvals" }, { eventType: event_type, eventId: event_id }));
        }

        if (event_type === "payment_submitted") {
          const pay = await adminFsGetDoc(`payments/${event_id}`);
          if (!pay || pay["status"] !== "pending") return Response.json({ skipped: "not pending" });
          const flat = typeof pay["flat_id"] === "string" ? await adminFsGetDoc(`flats/${pay["flat_id"]}`) : null;
          const soc = (typeof pay["society_id"] === "string" ? pay["society_id"] : null) ?? (typeof flat?.["society_id"] === "string" ? flat["society_id"] : null);
          const flatNo = flat ? String(flat["flat_number"] ?? "Flat") : "Flat";
          const { isTreasurerOwnedPayment } = await import("@/lib/permissions");
          const allRoles = await adminFsListCollection("user_roles");
          const treasurerIds = new Set(
            allRoles
              .filter((d) => extractRole(d) === "treasurer" && (!soc || belongsToSociety(d["society_id"], soc)))
              .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
              .filter(Boolean),
          );
          const recordedBy = typeof pay["recorded_by"] === "string" ? pay["recorded_by"] : null;
          const forPresident = isTreasurerOwnedPayment(
            {
              recorded_by: recordedBy,
              flat_owner_user_id: typeof flat?.["resident_user_id"] === "string" ? flat["resident_user_id"] : null,
              flat_tenant_user_id: typeof flat?.["tenant_user_id"] === "string" ? flat["tenant_user_id"] : null,
              requires_president_approval: pay["requires_president_approval"] === true,
            },
            treasurerIds,
          );
          const targetRoles = new Set(forPresident ? ["president", "admin"] : ["treasurer", "admin"]);
          const targets = allRoles
            .filter((d) => targetRoles.has(extractRole(d)) && (!soc || belongsToSociety(d["society_id"], soc)))
            .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
            .filter((uid) => uid.length > 0 && uid !== recordedBy);
          return Response.json(
            await sendPushToUsers(
              targets,
              {
                title: forPresident ? `Treasurer payment for ${flatNo}` : `Payment pending for ${flatNo}`,
                body: `₹${Number(pay["amount"] ?? 0)} submitted for ${forPresident ? "President approval" : "confirmation"}.`,
                url: forPresident ? "/approvals" : "/payments",
              },
              { eventType: event_type, eventId: event_id },
            ),
          );
        }

        if (event_type === "payment_confirmed") {
          const pay = await adminFsGetDoc(`payments/${event_id}`);
          if (!pay || pay["status"] !== "confirmed") return Response.json({ skipped: "not confirmed" });
          const flat = typeof pay["flat_id"] === "string" ? await adminFsGetDoc(`flats/${pay["flat_id"]}`) : null;
          const uid = flat?.["resident_user_id"];
          if (typeof uid !== "string" || !uid) return Response.json({ skipped: "no owner" });
          const flatNo = String(flat?.["flat_number"] ?? "");
          return Response.json(
            await sendPushToUsers(
              [uid],
              { title: "Payment confirmed", body: `Your ₹${Number(pay["amount"] ?? 0)} maintenance payment for ${flatNo} is confirmed.`, url: "/payments" },
              { eventType: event_type, eventId: event_id },
            ),
          );
        }

        if (event_type === "poll_opened") {
          const poll = await adminFsGetDoc(`society_polls/${event_id}`);
          if (!poll || poll["status"] !== "open") return Response.json({ skipped: "not open" });
          const soc = typeof poll["society_id"] === "string" ? poll["society_id"] : null;
          const flats = await adminFsListCollection("flats");
          const users = flats
            .filter((d) => !soc || belongsToSociety(d["society_id"], soc))
            .map((d) => d["resident_user_id"])
            .filter((v): v is string => typeof v === "string" && v.length > 0);
          return Response.json(await sendPushToUsers(users, { title: "New society poll", body: String(poll["title"] ?? "New poll"), url: "/polls" }, { eventType: event_type, eventId: event_id }));
        }

        if (event_type === "announcement_published") {
          const ann = await adminFsGetDoc(`announcements/${event_id}`);
          if (!ann || !ann["published"]) return Response.json({ skipped: "not published" });
          const soc = typeof ann["society_id"] === "string" ? ann["society_id"] : null;
          const flats = await adminFsListCollection("flats");
          const users = flats
            .filter((d) => !soc || belongsToSociety(d["society_id"], soc))
            .map((d) => d["resident_user_id"])
            .filter((v): v is string => typeof v === "string" && v.length > 0);
          return Response.json(await sendPushToUsers(users, { title: "Society announcement", body: String(ann["title"] ?? "Announcement"), url: "/announcements" }, { eventType: event_type, eventId: event_id }));
        }

        if (event_type === "complaint_updated") {
          const n = await adminFsGetDoc(`complaint_notifications/${event_id}`);
          if (!n || typeof n["recipient_id"] !== "string") return Response.json({ skipped: "not found" });
          return Response.json(await sendPushToUsers([n["recipient_id"]], { title: "Complaint update", body: String(n["message"] ?? ""), url: "/complaints" }, { eventType: event_type, eventId: event_id }));
        }

        if (event_type === "flat_registration_submitted") {
          const reg = await adminFsGetDoc(`flat_registrations/${event_id}`);
          if (!reg || reg["status"] !== "pending") return Response.json({ skipped: "not pending" });
          const soc = typeof reg["society_id"] === "string" ? reg["society_id"] : null;
          const flatNo = String(reg["flat_number"] ?? "Flat");
          const ownerName = String(reg["owner_name"] ?? "Resident");
          return Response.json(
            await sendPushToUsers(
              await usersByRoles(["president", "secretary"], soc),
              {
                title: "New flat onboarding submitted",
                body: `Flat ${flatNo} (${ownerName}) submitted details for review.`,
                url: "/approvals",
              },
              { eventType: event_type, eventId: event_id },
            ),
          );
        }

        const run = await adminFsGetDoc(`reminder_runs/${event_id}`);
        if (!run || typeof run["run_date"] !== "string") return Response.json({ skipped: "no run" });
        const allReminders = await adminFsListCollection("maintenance_reminders");
        const flatIds = new Set(
          allReminders
            .filter((d) => d["reminder_date"] === run["run_date"] && d["email_status"] !== "skipped")
            .map((d) => d["flat_id"])
            .filter((v): v is string => typeof v === "string" && v.length > 0),
        );
        const flats = await adminFsListCollection("flats");
        const users = flats
          .filter((f) => flatIds.has(String(f["id"] ?? "")))
          .map((f) => f["resident_user_id"])
          .filter((v): v is string => typeof v === "string" && v.length > 0);
        return Response.json(await sendPushToUsers(users, { title: "Maintenance reminder", body: "Your society maintenance payment is due.", url: "/payments" }, { eventType: event_type, eventId: event_id }));
      },
    },
  },
});
