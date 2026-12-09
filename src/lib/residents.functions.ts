import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { lookupFirebaseAuthUser, manageFirebaseAuthUser } from "@/integrations/firebase/auth-admin.server";
import { adminAuthSetCustomClaims } from "@/integrations/firebase/admin-rest.server";
import { fsAddDoc, fsGetDoc, fsGetTargetUserRole, fsPatchDoc, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { belongsToSociety, extractRole } from "@/lib/society-scope";

const schema = z.object({
  flatId: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(6),
});

async function getCallerInfo(token: string, userId: string): Promise<{ role: string | null; societyId: string | null }> {
  const roleDoc = await fsGetDoc(token, `user_roles/${userId}`).catch(() => null);
  if (!roleDoc) return { role: null, societyId: null };
  return {
    role: extractRole(roleDoc),
    societyId: typeof roleDoc["society_id"] === "string" ? roleDoc["society_id"] : null,
  };
}

async function requireRoleManager(token: string, userId: string) {
  const info = await getCallerInfo(token, userId);
  if (info.role !== "admin" && info.role !== "president") {
    throw new Error("Only committee admins can manage owner logins.");
  }
  return info;
}

async function getSocietyFlatLimit(token: string, societyId: string): Promise<number | null> {
  const soc = await fsGetDoc(token, `societies/${societyId}`).catch(() => null);
  const limit = Number(soc?.["total_flats"] ?? 0);
  return Number.isFinite(limit) && limit > 0 ? limit : null;
}

export const createResidentLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }) => {
    const caller = await requireRoleManager(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { ok: false as const, error: "Flat not found." };
    if (caller.role === "president" && !belongsToSociety(flat["society_id"], caller.societyId)) {
      return { ok: false as const, error: "This flat belongs to another society." };
    }
    const flatSocietyId = String(flat["society_id"] ?? caller.societyId ?? "s1");
    if (!flat["resident_user_id"]) {
      const limit = await getSocietyFlatLimit(context.firebaseToken, flatSocietyId);
      if (limit !== null) {
        const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId).catch(() => []);
        const activeLogins = allFlats.filter(
          (f) =>
            belongsToSociety(f["society_id"], flatSocietyId) &&
            Boolean(f["resident_user_id"]) &&
            f["id"] !== data.flatId,
        ).length;
        if (activeLogins >= limit) {
          return {
            ok: false as const,
            error: `Resident login limit reached (${limit} flats). Ask Admin to increase total flats.`,
          };
        }
      }
    }
    const email = data.email.trim().toLowerCase();

    const existing = await lookupFirebaseAuthUser(context.firebaseToken, { email });
    let residentId = existing?.uid ?? null;
    let linkedExisting = Boolean(residentId);
    let createdNewAuth = false;

    if (!residentId) {
      residentId = crypto.randomUUID();
      try {
        const result = await manageFirebaseAuthUser(context.firebaseToken, {
          action: "create",
          uid: residentId,
          email,
          password: data.password,
        });
        linkedExisting = result.created === false;
        createdNewAuth = result.created !== false;
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        if (/weak|easy to guess|pwned|common/i.test(msg)) {
          return {
            ok: false as const,
            error:
              "This password is too common. Please use a stronger one, e.g. mix of letters, numbers and a symbol like Flat#A101-2026.",
          };
        }
        return { ok: false as const, error: msg || "Could not create the Firebase login." };
      }
    }

    try {
      const { roleDoc: existingRole, crossSociety } = await fsGetTargetUserRole(context.firebaseToken, residentId, createdNewAuth);
      const existingSoc = typeof existingRole?.["society_id"] === "string" ? existingRole["society_id"].trim() : "";
      if (crossSociety || (existingSoc && existingSoc !== flatSocietyId)) {
        return { ok: false as const, error: "This email is already registered under another society." };
      }
      if (!createdNewAuth && (!existingRole || extractRole(existingRole) === "resident")) {
        const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId).catch(() => []);
        const hasOtherFlat = allFlats.some((f) => f["resident_user_id"] === residentId && f["id"] !== data.flatId);
        if (!hasOtherFlat) {
          await manageFirebaseAuthUser(context.firebaseToken, {
            action: "update",
            uid: residentId,
            password: data.password,
          });
          linkedExisting = false;
        }
      }
      if (!existingRole) {
        await fsPatchDoc(context.firebaseToken, `user_roles/${residentId}`, { role: "resident", society_id: flatSocietyId, must_change_password: true, created_at: new Date().toISOString() });
        await adminAuthSetCustomClaims(residentId, { role: "resident", society_id: flatSocietyId }).catch(() => {});
      }
      await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, {
        resident_user_id: residentId,
        updated_at: new Date().toISOString(),
      });
    } catch (err) {
      if (createdNewAuth) {
        await manageFirebaseAuthUser(context.firebaseToken, { action: "rollback", uid: residentId }).catch(() => {});
      }
      return { ok: false as const, error: err instanceof Error ? err.message : "Could not link login to flat." };
    }

    return { ok: true as const, email, linkedExisting };
  });

export const getResidentLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => z.object({ flatId: z.string().min(1) }).parse(data))
  .handler(async ({ data, context }) => {
    const caller = await requireRoleManager(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { email: null, otherFlats: [] as string[] };
    const flatSocietyId = String(flat["society_id"] ?? "s1");
    if (caller.role === "president" && !belongsToSociety(flatSocietyId, caller.societyId)) {
      throw new Error("This flat belongs to another society.");
    }
    const residentUserId = typeof flat?.["resident_user_id"] === "string" ? flat["resident_user_id"] : null;
    const tenantUserId = typeof flat?.["tenant_user_id"] === "string" ? flat["tenant_user_id"] : null;
    const tenantFbUser = tenantUserId
      ? await lookupFirebaseAuthUser(context.firebaseToken, { uid: tenantUserId }).catch(() => null)
      : null;
    const tenantEmail = tenantFbUser?.email ?? (typeof flat?.["tenant_email"] === "string" ? flat["tenant_email"] : null);
    if (!residentUserId) {
      return { email: null, otherFlats: [] as string[], tenantUserId, tenantEmail };
    }
    const firebaseUser = await lookupFirebaseAuthUser(context.firebaseToken, { uid: residentUserId });
    const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId);
    const otherFlats = allFlats
      .filter((f) => f["resident_user_id"] === residentUserId && f["id"] !== data.flatId && belongsToSociety(f["society_id"], flatSocietyId))
      .map((f) => String(f["flat_number"] ?? ""));
    return { email: firebaseUser?.email ?? null, otherFlats, tenantUserId, tenantEmail };
  });

export const updateResidentLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        flatId: z.string().min(1),
        action: z.enum(["email", "password", "unlink"]),
        email: z.string().email().optional(),
        password: z.string().min(6).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const caller = await requireRoleManager(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { ok: false as const, error: "Flat not found." };
    if (caller.role === "president" && !belongsToSociety(flat["society_id"], caller.societyId)) {
      return { ok: false as const, error: "This flat belongs to another society." };
    }
    const userId = typeof flat["resident_user_id"] === "string" ? flat["resident_user_id"] : null;
    if (!userId) return { ok: false as const, error: "This flat has no login linked." };
    const { role: targetRole, societyId: targetSoc } = await getCallerInfo(context.firebaseToken, userId);
    if (caller.role === "president" && targetSoc && !belongsToSociety(targetSoc, caller.societyId)) {
      return { ok: false as const, error: "This login belongs to another society." };
    }
    if (data.action !== "unlink" && targetRole && targetRole !== "resident") {
      return { ok: false as const, error: "This login belongs to a committee member. They can change it from their own account." };
    }
    if (data.action === "email" && !data.email) {
      return { ok: false as const, error: "Enter a valid email address." };
    }
    if (data.action === "password" && !data.password) {
      return { ok: false as const, error: "Enter a password of at least 6 characters." };
    }
    if (data.action === "unlink") {
      await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, { resident_user_id: null });
      return { ok: true as const };
    }
    try {
      await manageFirebaseAuthUser(context.firebaseToken, {
        action: "update",
        uid: userId,
        ...(data.action === "email"
          ? { email: (data.email ?? "").trim().toLowerCase() }
          : { password: data.password ?? "" }),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (/already|exists|registered/i.test(msg)) return { ok: false as const, error: "Another login already uses this email." };
      if (/weak|easy to guess|pwned|common/i.test(msg)) return { ok: false as const, error: "This password is too common. Please use a stronger one." };
      console.error("Firebase resident account update failed", error);
      return { ok: false as const, error: msg || "Could not update the Firebase login. Please try again." };
    }
    return { ok: true as const };
  });

export const approveFlatRegistration = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data, context }) => {
    const caller = await requireRoleManager(context.firebaseToken, context.userId);
    const reg = await fsGetDoc(context.firebaseToken, `flat_registrations/${data.id}`);
    if (!reg) throw new Error("Submission not found.");
    if (reg["status"] === "imported") throw new Error("This submission has already been imported.");

    const now = new Date().toISOString();
    const flatNumber = String(reg["flat_number"] ?? "").trim();
    const societyId = String(reg["society_id"] ?? "s1");
    if (caller.role === "president" && !belongsToSociety(societyId, caller.societyId)) {
      throw new Error("This submission belongs to another society.");
    }
    const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", societyId);
    let flat = allFlats.find(
      (f) =>
        String(f["society_id"] ?? "s1") === societyId &&
        String(f["flat_number"] ?? "").trim().toLowerCase() === flatNumber.toLowerCase(),
    );
    let flatId = flat ? String(flat["id"]) : "";
    if (!flatId) {
      const limit = await getSocietyFlatLimit(context.firebaseToken, societyId);
      if (limit !== null) {
        const societyFlats = allFlats.filter((f) => belongsToSociety(f["society_id"], societyId));
        if (societyFlats.length >= limit) {
          throw new Error(`Flat limit reached (${limit} flats). Ask Admin to increase total flats.`);
        }
      }
      flatId = await fsAddDoc(context.firebaseToken, "flats", {
        society_id: societyId,
        flat_number: flatNumber,
        floor: reg["floor"] ?? null,
        resident_name: String(reg["owner_name"] ?? ""),
        mobile: String(reg["mobile"] ?? ""),
        owner_email: reg["owner_email"] ?? null,
        occupancy: String(reg["occupancy"] ?? "owner"),
        tenant_name: reg["tenant_name"] ?? null,
        tenant_phone: reg["tenant_phone"] ?? null,
        parking_slot: reg["parking_slot"] ?? null,
        vehicle_type: reg["vehicle_type"] ?? "none",
        vehicle_numbers: reg["vehicle_numbers"] ?? null,
        house_tax_number: reg["house_tax_number"] ?? null,
        aadhaar_number: reg["aadhaar_number"] ?? null,
        billing_start: now.slice(0, 7),
        resident_user_id: null,
        created_at: now,
        updated_at: now,
      });
    }
    await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
      status: "imported",
      updated_at: now,
    });

    const ownerEmail = typeof reg["owner_email"] === "string" ? reg["owner_email"].trim().toLowerCase() : "";
    if (!ownerEmail) return { ok: true as const, login: "no-email" as const };
    if (flat?.["resident_user_id"]) return { ok: true as const, login: "exists" as const };

    const mobilePassword = String(reg["mobile"] ?? "").trim();
    let userId: string | null = null;
    try {
      const existing = await lookupFirebaseAuthUser(context.firebaseToken, { email: ownerEmail });
      userId = existing?.uid ?? null;
    } catch {
      userId = null;
    }
    let createdNewAuth = false;
    if (!userId) {
      userId = crypto.randomUUID();
      try {
        const res = await manageFirebaseAuthUser(context.firebaseToken, {
          action: "create",
          uid: userId,
          email: ownerEmail,
          password: mobilePassword,
        });
        createdNewAuth = res.created !== false;
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        console.error("Firebase registration account provisioning failed", error);
        return {
          ok: true as const,
          login: "failed" as const,
          error: /weak|guess|pwned|common/i.test(msg)
            ? "Flat added, but the mobile number is too common to use as a password. Use Create login to set another password."
            : "Flat added, but its Firebase login could not be created.",
        };
      }
    }
    const { roleDoc: existingRole, crossSociety } = await fsGetTargetUserRole(context.firebaseToken, userId, createdNewAuth);
    const existingSoc = typeof existingRole?.["society_id"] === "string" ? existingRole["society_id"].trim() : "";
    if (crossSociety || (existingSoc && existingSoc !== societyId)) {
      return {
        ok: true as const,
        login: "failed" as const,
        error: "Flat added, but this email already belongs to another society.",
      };
    }
    let usedExistingPassword = false;
    if (!createdNewAuth) {
      const hasOtherFlat = allFlats.some((f) => f["resident_user_id"] === userId && f["id"] !== flatId);
      if (!hasOtherFlat && (!existingRole || extractRole(existingRole) === "resident") && mobilePassword.length >= 6) {
        try {
          await manageFirebaseAuthUser(context.firebaseToken, {
            action: "update",
            uid: userId,
            password: mobilePassword,
          });
        } catch {
          usedExistingPassword = true;
        }
      } else {
        usedExistingPassword = true;
      }
    }
    if (!existingRole) {
      await fsPatchDoc(context.firebaseToken, `user_roles/${userId}`, { role: "resident", society_id: societyId, must_change_password: true, created_at: now });
    }
    await fsPatchDoc(context.firebaseToken, `flats/${flatId}`, { resident_user_id: userId, updated_at: now });
    return { ok: true as const, login: usedExistingPassword ? ("linked-existing" as const) : ("created" as const), email: ownerEmail };
  });

const tenantLoginSchema = z.object({
  flatId: z.string().min(1),
  action: z.enum(["link", "unlink"]).default("link"),
  email: z.string().email().optional(),
  password: z.string().min(6).optional(),
  mustChangePassword: z.boolean().optional(),
});

/** Links or removes an isolated per-flat tenant login (`tenant_user_id`) without sharing the owner's other flats. */
export const manageTenantLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => tenantLoginSchema.parse(data))
  .handler(async ({ data, context }) => {
    const caller = await requireRoleManager(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { ok: false as const, error: "Flat not found." };
    const flatSocietyId = String(flat["society_id"] ?? caller.societyId ?? "s1");
    if (caller.role === "president" && !belongsToSociety(flatSocietyId, caller.societyId)) {
      return { ok: false as const, error: "This flat belongs to another society." };
    }
    const now = new Date().toISOString();
    if (data.action === "unlink") {
      await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, {
        tenant_user_id: null,
        updated_at: now,
      });
      return { ok: true as const, email: null, linkedExisting: false };
    }

    const email = (data.email ?? "").trim().toLowerCase();
    const password = data.password ?? "";
    if (!email || password.length < 6) {
      return { ok: false as const, error: "Enter a valid tenant email and password (min 6 characters)." };
    }

    const existing = await lookupFirebaseAuthUser(context.firebaseToken, { email });
    let tenantUid = existing?.uid ?? null;
    let linkedExisting = Boolean(tenantUid);
    let createdNewAuth = false;

    if (!tenantUid) {
      tenantUid = crypto.randomUUID();
      try {
        const result = await manageFirebaseAuthUser(context.firebaseToken, {
          action: "create",
          uid: tenantUid,
          email,
          password,
        });
        linkedExisting = result.created === false;
        createdNewAuth = result.created !== false;
      } catch (error) {
        const msg = error instanceof Error ? error.message : "";
        if (/weak|easy to guess|pwned|common/i.test(msg)) {
          return {
            ok: false as const,
            error: "This password is too common. Please use a stronger password with letters, numbers and a symbol.",
          };
        }
        return { ok: false as const, error: msg || "Could not create the tenant login." };
      }
    }

    try {
      const { roleDoc: existingRole, crossSociety } = await fsGetTargetUserRole(context.firebaseToken, tenantUid, createdNewAuth);
      const existingSoc = typeof existingRole?.["society_id"] === "string" ? existingRole["society_id"].trim() : "";
      if (crossSociety || (existingSoc && existingSoc !== flatSocietyId)) {
        return { ok: false as const, error: "This email is already registered under another society." };
      }
      if (existingRole && extractRole(existingRole) !== "resident") {
        return { ok: false as const, error: "This email belongs to a committee or admin account." };
      }
      const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId).catch(() => []);
      if (allFlats.some((f) => f["resident_user_id"] === tenantUid)) {
        return { ok: false as const, error: "This email is already linked as a flat owner." };
      }
      if (!createdNewAuth && !allFlats.some((f) => f["tenant_user_id"] === tenantUid && f["id"] !== data.flatId)) {
        await manageFirebaseAuthUser(context.firebaseToken, {
          action: "update",
          uid: tenantUid,
          password,
        });
        linkedExisting = false;
      }
      if (!existingRole) {
        await fsPatchDoc(context.firebaseToken, `user_roles/${tenantUid}`, {
          role: "resident",
          roles: ["resident"],
          society_id: flatSocietyId,
          must_change_password: data.mustChangePassword ?? true,
          created_at: now,
        });
        await adminAuthSetCustomClaims(tenantUid, { role: "resident", society_id: flatSocietyId }).catch(() => {});
      }
      await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, {
        occupancy: "rented",
        tenant_user_id: tenantUid,
        tenant_email: email,
        updated_at: now,
      });
    } catch (err) {
      if (createdNewAuth) {
        await manageFirebaseAuthUser(context.firebaseToken, { action: "rollback", uid: tenantUid }).catch(() => {});
      }
      return { ok: false as const, error: err instanceof Error ? err.message : "Could not link tenant login to flat." };
    }
    return { ok: true as const, email, linkedExisting };
  });
