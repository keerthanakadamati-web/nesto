import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { lookupFirebaseAuthUser, manageFirebaseAuthUser } from "@/integrations/firebase/auth-admin.server";
import { adminAuthSetCustomClaims } from "@/integrations/firebase/admin-rest.server";
import { fsAddDoc, fsGetDoc, fsGetTargetUserRole, fsPatchDoc } from "@/integrations/firebase/firestore-rest.server";
import { belongsToSociety, extractRole } from "@/lib/society-scope";

// Passwords are supplied only by the President at execution and never stored in proposals.
export const approveOwnerLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().min(1), comment: z.string(), password: z.string() }).parse(input))
  .handler(async ({ data, context }) => {
    const roleDoc = await fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`).catch(() => null);
    const role = extractRole(roleDoc);
    if (role !== "president") return { ok: false, error: "Only the President can approve." };
    const callerSocietyId = typeof roleDoc?.["society_id"] === "string" && roleDoc["society_id"].trim() ? roleDoc["society_id"].trim() : null;
    if (!callerSocietyId) return { ok: false, error: "Your account is not linked to a society." };

    const proposal = await fsGetDoc(context.firebaseToken, `change_proposals/${data.id}`).catch(() => null);
    if (!proposal || proposal["status"] !== "pending" || proposal["action"] !== "create_login" || proposal["submitted_by"] === context.userId) {
      return { ok: false, error: "This login request cannot be approved." };
    }
    if (!belongsToSociety(proposal["society_id"], callerSocietyId)) {
      return { ok: false, error: "This login request belongs to another society." };
    }
    const flatKey = String(proposal["target_key"] ?? proposal["record_key"] ?? "");
    const flatDoc = flatKey ? await fsGetDoc(context.firebaseToken, `flats/${flatKey}`).catch(() => null) : null;
    if (flatDoc && !belongsToSociety(flatDoc["society_id"], callerSocietyId)) {
      return { ok: false, error: "This login request belongs to another society." };
    }
    const targetSocietyId = String(flatDoc?.["society_id"] ?? proposal["society_id"] ?? callerSocietyId);
    const values = proposal["proposed_values"];
    if (!values || typeof values !== "object" || Array.isArray(values) || typeof (values as Record<string, unknown>)["email"] !== "string") {
      return { ok: false, error: "Missing requested email." };
    }
    const email = String((values as Record<string, unknown>)["email"]).trim().toLowerCase();

    let userId: string | undefined;
    try {
      const existing = await lookupFirebaseAuthUser(context.firebaseToken, { email });
      userId = existing?.uid;
    } catch (lookupError) {
      console.error("Firebase owner account lookup failed", lookupError);
      return { ok: false, error: "Could not check existing owner accounts." };
    }
    let createdNewAuth = false;
    if (!userId) {
      if (data.password.length < 8) return { ok: false, error: "Enter a strong temporary password of at least 8 characters for a new owner." };
      userId = crypto.randomUUID();
      try {
        const res = await manageFirebaseAuthUser(context.firebaseToken, {
          action: "create",
          uid: userId,
          email,
          password: data.password,
        });
        createdNewAuth = res.created !== false;
      } catch (createError) {
        console.error("Firebase owner account provisioning failed", createError);
        return {
          ok: false,
          error: createError instanceof Error ? createError.message : "Could not create the Firebase login. Please try again.",
        };
      }
    }

    const now = new Date().toISOString();
    try {
      const { roleDoc: existingRole, crossSociety } = await fsGetTargetUserRole(context.firebaseToken, userId, createdNewAuth);
      if (crossSociety) {
        return { ok: false, error: "This email already belongs to another society." };
      }
      if (existingRole) {
        const existingSoc = typeof existingRole["society_id"] === "string" ? existingRole["society_id"].trim() : "";
        if (existingSoc && existingSoc !== targetSocietyId) {
          return { ok: false, error: "This email already belongs to another society." };
        }
      } else {
        await fsPatchDoc(context.firebaseToken, `user_roles/${userId}`, { role: "resident", society_id: targetSocietyId, must_change_password: true, created_at: now });
        await adminAuthSetCustomClaims(userId, { role: "resident", society_id: targetSocietyId }).catch(() => {});
      }
      if (flatKey) {
        await fsPatchDoc(context.firebaseToken, `flats/${flatKey}`, { resident_user_id: userId, updated_at: now });
      }
      await fsPatchDoc(context.firebaseToken, `change_proposals/${data.id}`, {
        status: "approved",
        reviewed_at: now,
        reviewed_by: context.userId,
        review_comment: data.comment,
      });
      await fsAddDoc(context.firebaseToken, "change_audit", {
        society_id: targetSocietyId,
        proposal_id: data.id,
        event: "applied",
        occurred_at: now,
        actor_id: context.userId,
        comment: data.comment || null,
        proposed_values: { email, resident_user_id: userId },
      });
    } catch (err) {
      if (createdNewAuth) {
        await manageFirebaseAuthUser(context.firebaseToken, { action: "rollback", uid: userId }).catch(() => {});
      }
      return { ok: false, error: err instanceof Error ? err.message : "Could not apply approval." };
    }
    return { ok: true, error: "" };
  });
