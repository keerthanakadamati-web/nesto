import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { lookupFirebaseAuthUser, manageFirebaseAuthUser } from "@/integrations/firebase/auth-admin.server";
import { adminAuthSetCustomClaims } from "@/integrations/firebase/admin-rest.server";
import { fsGetDoc, fsPatchDoc } from "@/integrations/firebase/firestore-rest.server";
import { linkUnlinkedFlatsForUser } from "@/lib/flat-link.server";
import { normalizeEmail } from "@/lib/account-actions";

const schema = z.object({
  societyId: z.string().min(1),
  role: z.enum(["president", "secretary", "treasurer"]),
  fullName: z.string().trim().min(1).max(100),
  email: z.string().trim().email(),
  password: z.string().min(8).max(72).optional().or(z.literal("")),
});

export const saveSocietyCommitteeMember = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }) => {
    const callerRoleDoc = await fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`);
    if (callerRoleDoc?.["role"] !== "admin") {
      return { ok: false as const, error: "Only Admin can set apartment committees." };
    }
    const email = normalizeEmail(data.email);
    const society = await fsGetDoc(context.firebaseToken, `societies/${data.societyId}`);
    if (!society) return { ok: false as const, error: "Apartment not found." };

    let existing;
    try {
      existing = await lookupFirebaseAuthUser(context.firebaseToken, { email });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      console.error("Firebase committee account lookup failed", error);
      return {
        ok: false as const,
        error: msg || "Could not look up the Firebase account. Please try again.",
      };
    }
    let userId = existing?.uid ?? null;
    if (!userId) {
      if (!data.password) {
        return { ok: false as const, error: "This email has no login yet. Please enter a password (8+ characters)." };
      }
      userId = crypto.randomUUID();
      try {
        await manageFirebaseAuthUser(context.firebaseToken, {
          action: "create",
          uid: userId,
          email,
          password: data.password,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        console.error("Firebase committee account provisioning failed", error);
        return {
          ok: false as const,
          error: /weak|guess|pwned|common/i.test(msg)
            ? "This password is too common. Please use a stronger one."
            : msg || "Could not create the Firebase login. Please try again.",
        };
      }
    } else if (data.password) {
      try {
        await manageFirebaseAuthUser(context.firebaseToken, {
          action: "update",
          uid: userId,
          password: data.password,
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        console.error("Firebase committee password update failed", error);
        return {
          ok: false as const,
          error: /weak|guess|pwned|common/i.test(msg)
            ? "This password is too common. Please use a stronger one."
            : msg || "Could not update the Firebase password. Please try again.",
        };
      }
    }

    const now = new Date().toISOString();
    await Promise.all([
      fsPatchDoc(context.firebaseToken, `society_committee/${data.societyId}_${data.role}`, {
        society_id: data.societyId,
        role: data.role,
        user_id: userId,
        email,
        full_name: data.fullName,
        updated_at: now,
      }),
      fsPatchDoc(context.firebaseToken, `profiles/${userId}`, {
        user_id: userId,
        full_name: data.fullName,
        updated_at: now,
      }),
      fsPatchDoc(context.firebaseToken, `user_roles/${userId}`, {
        role: data.role,
        society_id: data.societyId,
      }),
      adminAuthSetCustomClaims(userId, { role: data.role, society_id: data.societyId }),
      linkUnlinkedFlatsForUser({ userId, verifiedEmail: email, societyId: data.societyId }).catch(() => []),
    ]);

    return { ok: true as const, active: true };
  });
