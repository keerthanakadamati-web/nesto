import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { lookupFirebaseAuthUser } from "@/integrations/firebase/auth-admin.server";
import { adminAuthSetCustomClaims, adminFsCreateDoc } from "@/integrations/firebase/admin-rest.server";
import { maskEmailForLog } from "@/lib/security-monitor";
import { fsAddDoc, fsGetDoc, fsPatchDoc } from "@/integrations/firebase/firestore-rest.server";
import { linkUnlinkedFlatsForUser } from "@/lib/flat-link.server";
import { assignableRoles, normalizeEmail } from "@/lib/account-actions";
import { extractRole } from "@/lib/society-scope";

export const assignRoleByEmail = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((input: unknown) => z.object({ email: z.string().trim().email(), role: z.enum(assignableRoles) }).parse(input))
  .handler(async ({ data, context }) => {
    try {
      const roleDoc = await fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`);
      const callerRole = roleDoc ? extractRole(roleDoc) : null;
      if (callerRole !== "admin" && callerRole !== "president" && callerRole !== "secretary") {
        return { ok: false, pending: false, error: "You do not have permission to manage roles." };
      }
      if (data.role === "admin" && callerRole !== "admin") {
        return { ok: false, pending: false, error: "Only an Admin can assign the Admin role." };
      }
      const callerSocietyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"] : null;
      if (callerRole !== "admin" && !callerSocietyId) {
        return { ok: false, pending: false, error: "Your account is not linked to a society." };
      }
      const user = await lookupFirebaseAuthUser(context.firebaseToken, { email: normalizeEmail(data.email) });
      const userId = user?.uid ?? null;
      if (!userId) return { ok: false, pending: false, error: "No registered account matches this email address." };

      const targetRoleDoc = await fsGetDoc(context.firebaseToken, `user_roles/${userId}`).catch(() => null);
      if (callerRole !== "admin" && targetRoleDoc) {
        const targetRole = extractRole(targetRoleDoc);
        if (targetRole === "admin") {
          return { ok: false, pending: false, error: "You cannot modify an Admin account." };
        }
        const targetSoc = typeof targetRoleDoc["society_id"] === "string" && targetRoleDoc["society_id"].trim()
          ? targetRoleDoc["society_id"].trim()
          : null;
        if (targetSoc && targetSoc !== callerSocietyId) {
          return { ok: false, pending: false, error: "This account belongs to another society and cannot be modified here." };
        }
      }

      const pending = callerRole === "secretary";
      if (pending) {
        await fsAddDoc(context.firebaseToken, "change_proposals", {
          module: "user_roles",
          action: "set_role",
          target_key: userId,
          ...(callerSocietyId ? { society_id: callerSocietyId } : {}),
          proposed_values: { role: data.role },
          status: "pending",
          submitted_by: context.userId,
          submitted_at: new Date().toISOString(),
        });
      } else {
        await fsPatchDoc(context.firebaseToken, `user_roles/${userId}`, {
          role: data.role,
          ...(callerSocietyId ? { society_id: callerSocietyId } : {}),
        });
        await adminAuthSetCustomClaims(userId, {
          role: data.role,
          society_id: data.role === "admin" ? null : callerSocietyId,
        }).catch(() => {});
        if (callerSocietyId && data.role !== "admin") {
          await linkUnlinkedFlatsForUser({
            userId,
            verifiedEmail: normalizeEmail(data.email),
            societyId: callerSocietyId,
          }).catch(() => []);
        }
      }
      await adminFsCreateDoc("security_events", crypto.randomUUID(), {
        event_type: "role_changed",
        severity: "warn",
        society_id: callerSocietyId,
        actor_uid: context.userId,
        actor_role: callerRole,
        target_hint: maskEmailForLog(data.email),
        ip_hash: null,
        country: null,
        user_agent: null,
        detail: `${pending ? "Proposed" : "Changed"} role to ${data.role}`,
        created_at: new Date().toISOString(),
      }).catch(() => {});
      return { ok: true, pending, error: "" };
    } catch {
      return { ok: false, pending: false, error: "Could not change this role. Please try again." };
    }
  });
