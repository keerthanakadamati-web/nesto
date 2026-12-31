import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { adminFsGetDoc, adminFsListCollection } from "@/integrations/firebase/admin-rest.server";
import { fsGetDoc, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { sendDirectPushToSubscriptions, sendPushToUsers, sendTestPushToSubscription, vapidPublicKey } from "@/lib/web-push.server";

export const getPushPublicKey = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async () => {
    try {
      return { publicKey: await vapidPublicKey() };
    } catch {
      return { publicKey: null };
    }
  });

const testPushSchema = z.object({
  endpoint: z.string().url(),
  p256dh: z.string().min(1),
  auth: z.string().min(1),
});

export const sendTestPush = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => testPushSchema.parse(data))
  .handler(async ({ data }) => {
    try {
      return await sendTestPushToSubscription(data);
    } catch (err) {
      return { accepted: 0, status: 500, detail: err instanceof Error ? err.message : "Push request failed" };
    }
  });

const pushEventSchema = z.object({
  eventType: z.enum([
    "approval_needed",
    "approval_decided",
    "payment_submitted",
    "payment_decided",
    "announcement_published",
    "poll_published",
    "complaint_updated",
    "maintenance_reminder",
    "house_tax_reminder",
    "report_submitted",
    "report_decided",
    "chat_message",
  ]),
  eventId: z.string().min(1),
  societyId: z.string().nullable().optional(),
  title: z.string().optional(),
  body: z.string().optional(),
  recipientId: z.string().optional(),
  audience: z.string().optional(),
  module: z.string().optional(),
});

export type PushEventInput = z.infer<typeof pushEventSchema>;

export const notifyPushEvent = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => pushEventSchema.parse(data))
  .handler(async ({ data, context }) => {
    try {
      const hasAdminRest = Boolean(
        process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] || process.env["GOOGLE_SERVICE_ACCOUNT_JSON"],
      );
      const callerRoleDoc = hasAdminRest
        ? await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null)
        : await fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`).catch(() => null);
      const callerRole = callerRoleDoc ? extractRole(callerRoleDoc) : "resident";
      const callerSocietyId = typeof callerRoleDoc?.["society_id"] === "string" && callerRoleDoc["society_id"].trim()
        ? callerRoleDoc["society_id"].trim()
        : null;
      if (callerRole !== "admin" && data.societyId && callerSocietyId && data.societyId !== callerSocietyId) {
        return { sent: 0, skipped: 0, failed: 0 };
      }
      const effectiveSoc = callerRole === "admin" ? (data.societyId ?? callerSocietyId) : callerSocietyId;
      if (!effectiveSoc && data.eventType !== "maintenance_reminder" && data.eventType !== "house_tax_reminder") {
        return { sent: 0, skipped: 0, failed: 0 };
      }

      const sendSelfDirect = async (payload: { title: string; body: string; url: string }) => {
        const subDocs = await fsQueryEqual(context.firebaseToken, "push_subscriptions", "user_id", context.userId).catch(() => []);
        const activeSubs = subDocs
          .filter((d) => Boolean(d["enabled"]) && typeof d["endpoint"] === "string" && typeof d["p256dh"] === "string" && typeof d["auth"] === "string")
          .map((d) => ({
            endpoint: String(d["endpoint"]),
            p256dh: String(d["p256dh"]),
            auth: String(d["auth"]),
          }));
        return await sendDirectPushToSubscriptions(activeSubs, payload, `${data.eventType}-${data.eventId}`);
      };

      const usersByRoles = async (roles: string[], socId?: string | null) => {
        const targetSoc = socId ?? effectiveSoc;
        if (!targetSoc || !hasAdminRest) return [];
        const allRoles = await adminFsListCollection("user_roles");
        const allowed = new Set(roles);
        return allRoles
          .filter((d) => allowed.has(extractRole(d)) && belongsToSociety(d["society_id"], targetSoc))
          .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
          .filter((uid) => uid.length > 0 && uid !== context.userId);
      };

      const inSameSociety = async (uid: string) => {
        if (!hasAdminRest) return false;
        if (callerRole === "admin") return true;
        const targetRole = await adminFsGetDoc(`user_roles/${uid}`).catch(() => null);
        return targetRole ? belongsToSociety(targetRole["society_id"], effectiveSoc) : false;
      };

      if (data.eventType === "maintenance_reminder" || data.eventType === "house_tax_reminder") {
        let targets = [context.userId];
        if (data.recipientId && data.recipientId !== context.userId) {
          if (["admin", "president", "secretary", "treasurer"].includes(callerRole) && (await inSameSociety(data.recipientId))) {
            targets = [data.recipientId];
          }
        }
        const isHouseTax = data.eventType === "house_tax_reminder";
        const payload = {
          title: data.title || (isHouseTax ? "House tax reminder" : "Maintenance reminder"),
          body: data.body || (isHouseTax ? "Your municipal house tax payment is due soon." : "Your society maintenance payment is due."),
          url: isHouseTax ? "/my-flat" : "/my-maintenance",
        };
        if (!hasAdminRest) {
          if (targets.length === 1 && targets[0] === context.userId) {
            return await sendSelfDirect(payload);
          }
          return { accepted: 0, failed: 0, skipped: 0 };
        }
        return await sendPushToUsers(targets, payload, { eventType: data.eventType, eventId: data.eventId });
      }

      if (!hasAdminRest) {
        return { sent: 0, skipped: 0, failed: 0 };
      }

      if (data.eventType === "payment_submitted") {
        const pay = await adminFsGetDoc(`payments/${data.eventId}`);
        const soc = (typeof pay?.["society_id"] === "string" ? pay["society_id"] : null) ?? effectiveSoc;
        if (callerRole !== "admin" && soc !== effectiveSoc) return { sent: 0, skipped: 0, failed: 0 };
        const allRoles = await adminFsListCollection("user_roles");
        const targetRoles = ["treasurer", "admin"];
        const users = allRoles
          .filter((d) => targetRoles.includes(extractRole(d)) && belongsToSociety(d["society_id"], soc))
          .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
          .filter((uid) => uid.length > 0 && uid !== context.userId);
        return await sendPushToUsers(
          users,
          {
            title: data.title || "Payment to confirm",
            body: data.body || `₹${Number(pay?.["amount"] ?? 0)} waiting for Treasurer.`,
            url: "/payments",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "payment_decided") {
        const pay = await adminFsGetDoc(`payments/${data.eventId}`);
        if (!pay) return { sent: 0, skipped: 0, failed: 0 };
        const flat = typeof pay["flat_id"] === "string" ? await adminFsGetDoc(`flats/${pay["flat_id"]}`) : null;
        const uid = flat?.["resident_user_id"];
        if (typeof uid !== "string" || !uid) return { sent: 0, skipped: 0, failed: 0 };
        const confirmed = pay["status"] === "confirmed";
        return await sendPushToUsers(
          [uid],
          {
            title: confirmed ? "Payment confirmed" : "Payment not accepted",
            body: `Your ₹${Number(pay["amount"] ?? 0)} maintenance payment is ${confirmed ? "confirmed" : "marked not received"}.`,
            url: "/my-payments",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "approval_needed") {
        const mod = data.module ?? "";
        const roles =
          mod === "payments" || mod === "fund_years"
            ? ["treasurer", "admin"]
            : mod === "expenses" || mod === "recurring_entries" || mod === "complaints"
              ? ["president", "secretary"]
              : ["president"];
        const users = await usersByRoles(roles, data.societyId ?? null);
        return await sendPushToUsers(
          users,
          {
            title: data.title || "Waiting for approval",
            body: data.body || `A ${mod.replace(/_/g, " ")} request needs your attention.`,
            url: "/approvals",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "approval_decided") {
        if (!data.recipientId || callerRole === "resident" || !(await inSameSociety(data.recipientId))) {
          return { sent: 0, skipped: 0, failed: 0 };
        }
        return await sendPushToUsers(
          [data.recipientId],
          {
            title: data.title || "Request updated",
            body: data.body || "Your approval request has been decided.",
            url: "/approvals",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "announcement_published") {
        if (callerRole === "resident") return { sent: 0, skipped: 0, failed: 0 };
        let users: string[];
        if (data.audience === "committee") {
          users = await usersByRoles(["president", "secretary", "treasurer"], effectiveSoc);
        } else {
          const [flats, committeeUsers] = await Promise.all([
            adminFsListCollection("flats"),
            usersByRoles(["president", "secretary", "treasurer"], effectiveSoc),
          ]);
          const residentUsers = flats
            .filter((f) => belongsToSociety(f["society_id"], effectiveSoc))
            .map((f) => f["resident_user_id"])
            .filter((v): v is string => typeof v === "string" && v.length > 0 && v !== context.userId);
          users = Array.from(new Set([...residentUsers, ...committeeUsers]));
        }
        return await sendPushToUsers(
          users,
          {
            title: data.title || "New announcement",
            body: data.body || "A new notice has been posted.",
            url: "/announcements",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "poll_published") {
        if (callerRole === "resident") return { sent: 0, skipped: 0, failed: 0 };
        const [flats, committeeUsers] = await Promise.all([
          adminFsListCollection("flats"),
          usersByRoles(["president", "secretary", "treasurer"], effectiveSoc),
        ]);
        const ownerUsers = flats
          .filter((f) => belongsToSociety(f["society_id"], effectiveSoc) && f["occupancy"] !== "rented")
          .map((f) => f["resident_user_id"])
          .filter((v): v is string => typeof v === "string" && v.length > 0 && v !== context.userId);
        const users = Array.from(new Set([...ownerUsers, ...committeeUsers]));
        return await sendPushToUsers(
          users,
          {
            title: data.title || "New poll — please vote",
            body: data.body || "A new society poll is open for voting.",
            url: "/polls",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "complaint_updated") {
        const users = data.recipientId
          ? ((await inSameSociety(data.recipientId)) ? [data.recipientId] : [])
          : await usersByRoles(["president", "secretary", "treasurer", "admin"], effectiveSoc);
        return await sendPushToUsers(
          users.filter((uid) => uid !== context.userId),
          {
            title: data.title || "Complaint update",
            body: data.body || "A complaint has a new update.",
            url: "/complaints",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "report_submitted") {
        const users = await usersByRoles(["president", "secretary"], effectiveSoc);
        return await sendPushToUsers(
          users,
          {
            title: data.title || "Financial report submitted",
            body: data.body || "A financial report is waiting for review and approval.",
            url: "/approvals",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "report_decided") {
        const rep =
          (await adminFsGetDoc(`societies/${effectiveSoc}/financial_reports/${data.eventId}`).catch(() => null)) ??
          (await adminFsGetDoc(`financial_reports/${data.eventId}`).catch(() => null));
        const targetUid =
          data.recipientId ||
          (typeof rep?.["prepared_by"] === "string" ? rep["prepared_by"] : "");
        if (!targetUid || targetUid === context.userId || !(await inSameSociety(targetUid))) {
          return { sent: 0, skipped: 0, failed: 0 };
        }
        return await sendPushToUsers(
          [targetUid],
          {
            title: data.title || "Financial report updated",
            body: data.body || "Your submitted financial report has an update.",
            url: "/dashboard",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      if (data.eventType === "chat_message") {
        const parts = data.eventId.split("__");
        const roomId = parts[1] ?? "general";
        let targets: string[] = [];
        if (roomId === "committee") {
          targets = await usersByRoles(["president", "secretary", "treasurer", "admin"], effectiveSoc);
        } else if (roomId.startsWith("direct_") && roomId.length > 7) {
          const flatId = roomId.slice("direct_".length);
          if (callerRole === "resident") {
            targets = await usersByRoles(["president", "secretary", "treasurer", "admin"], effectiveSoc);
          } else {
            const flat =
              (await adminFsGetDoc(`societies/${effectiveSoc}/flats/${flatId}`).catch(() => null)) ??
              (await adminFsGetDoc(`flats/${flatId}`).catch(() => null));
            const ownerUid = typeof flat?.["resident_user_id"] === "string" ? flat["resident_user_id"] : "";
            const tenantUid = typeof flat?.["tenant_user_id"] === "string" ? flat["tenant_user_id"] : "";
            targets = [ownerUid, tenantUid].filter((uid) => uid.length > 0 && uid !== context.userId);
          }
        } else {
          const [flats, subFlats, committeeUsers] = await Promise.all([
            adminFsListCollection("flats").catch(() => []),
            effectiveSoc ? adminFsListCollection(`societies/${effectiveSoc}/flats`).catch(() => []) : Promise.resolve([]),
            usersByRoles(["president", "secretary", "treasurer"], effectiveSoc),
          ]);
          const flatUsers = [...flats, ...subFlats]
            .filter((f) => belongsToSociety(f["society_id"], effectiveSoc))
            .flatMap((f) =>
              roomId === "owners"
                ? [f["resident_user_id"]]
                : [f["resident_user_id"], f["tenant_user_id"]],
            )
            .filter((v): v is string => typeof v === "string" && v.length > 0 && v !== context.userId);
          targets = Array.from(new Set([...flatUsers, ...committeeUsers]));
        }
        return await sendPushToUsers(
          targets,
          {
            title: data.title || "New SADANCHAT message",
            body: data.body || "You have a new message.",
            url: "/chat",
          },
          { eventType: data.eventType, eventId: data.eventId },
        );
      }

      return { sent: 0, skipped: 0, failed: 0 };
    } catch {
      return { sent: 0, skipped: 0, failed: 0 };
    }
  });

/**
 * Public self-onboarding webhook-free notification trigger.
 * Reads `flat_registrations/{id}` via Admin Firestore so only genuine pending registrations notify President & Secretary.
 */
export const notifyFlatRegistrationSubmitted = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ registrationId: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    try {
      const reg = await adminFsGetDoc(`flat_registrations/${data.registrationId}`).catch(() => null);
      if (!reg || reg["status"] !== "pending") {
        return { sent: 0, skipped: 0, failed: 0 };
      }
      const societyId = typeof reg["society_id"] === "string" ? reg["society_id"].trim() : "";
      if (!societyId) return { sent: 0, skipped: 0, failed: 0 };

      const [socDoc, allRoles] = await Promise.all([
        adminFsGetDoc(`societies/${societyId}`).catch(() => null),
        adminFsListCollection("user_roles").catch(() => []),
      ]);

      const targets = allRoles
        .filter((d) => {
          const r = extractRole(d);
          return (r === "president" || r === "secretary") && belongsToSociety(d["society_id"], societyId);
        })
        .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
        .filter((uid) => uid.length > 0);

      if (targets.length === 0) return { sent: 0, skipped: 0, failed: 0 };

      const flatNumber = String(reg["flat_number"] ?? "Flat").trim() || "Flat";
      const ownerName = String(reg["owner_name"] ?? "Resident").trim() || "Resident";
      const socSlug = typeof socDoc?.["slug"] === "string" && socDoc["slug"].trim() ? socDoc["slug"].trim() : "";
      const url = socSlug ? `/${socSlug}/approvals` : "/approvals";

      return await sendPushToUsers(
        targets,
        {
          title: "New flat onboarding submitted",
          body: `Flat ${flatNumber} (${ownerName}) submitted details for review.`,
          url,
        },
        { eventType: "flat_registration_submitted", eventId: data.registrationId },
      );
    } catch {
      return { sent: 0, skipped: 0, failed: 0 };
    }
  });
