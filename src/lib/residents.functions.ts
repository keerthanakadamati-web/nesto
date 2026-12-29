import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { lookupFirebaseAuthUser, manageFirebaseAuthUser } from "@/integrations/firebase/auth-admin.server";
import {
  adminAuthSetCustomClaims,
  adminCreateAuthUser,
  adminDeleteAuthUser,
  adminFsGetDoc,
  adminFsPatchDoc,
  adminFsQueryEqual,
  adminLookupUserByEmail,
  adminLookupUserEmail,
  adminUpdateAuthPassword,
} from "@/integrations/firebase/admin-rest.server";
import { fsAddDoc, fsGetDoc, fsGetTargetUserRole, fsPatchDoc, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { linkUnlinkedFlatsForUser } from "@/lib/flat-link.server";
import { canApproveFlatRegistration } from "@/lib/permissions";
import { normalizeFlatKey, parseMembersCount } from "@/lib/flat-registration";
import { resolveTenantLoginCallerAccess, validateTenantLinkTarget } from "@/lib/tenant-login-policy";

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

async function requireRegistrationManager(token: string, userId: string) {
  const info = await getCallerInfo(token, userId);
  if (!canApproveFlatRegistration(info.role as Parameters<typeof canApproveFlatRegistration>[0])) {
    throw new Error("Only the committee admin, president, or secretary can approve flat registrations.");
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
    const caller = await requireRegistrationManager(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { ok: false as const, error: "Flat not found." };
    if ((caller.role === "president" || caller.role === "secretary") && !belongsToSociety(flat["society_id"], caller.societyId)) {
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
    const useAdminRestPath = caller.role === "secretary";

    let existing: { uid: string; email: string | null } | null = null;
    try {
      existing = await lookupFirebaseAuthUser(context.firebaseToken, { email });
    } catch (lookupErr) {
      if (!useAdminRestPath) {
        return {
          ok: false as const,
          error: lookupErr instanceof Error ? lookupErr.message : "Could not check existing accounts.",
        };
      }
      existing = await adminLookupUserByEmail(email).catch(() => null);
    }

    let residentId = existing?.uid ?? null;
    let linkedExisting = Boolean(residentId);
    let createdNewAuth = false;

    if (!residentId) {
      residentId = crypto.randomUUID();
      try {
        if (useAdminRestPath) {
          await adminCreateAuthUser({ uid: residentId, email, password: data.password });
          createdNewAuth = true;
          linkedExisting = false;
        } else {
          const result = await manageFirebaseAuthUser(context.firebaseToken, {
            action: "create",
            uid: residentId,
            email,
            password: data.password,
          });
          linkedExisting = result.created === false;
          createdNewAuth = result.created !== false;
        }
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
      const { roleDoc: existingRole, crossSociety } = useAdminRestPath
        ? { roleDoc: createdNewAuth ? null : await adminFsGetDoc(`user_roles/${residentId}`), crossSociety: false }
        : await fsGetTargetUserRole(context.firebaseToken, residentId, createdNewAuth);
      const existingSoc = typeof existingRole?.["society_id"] === "string" ? existingRole["society_id"].trim() : "";
      if (crossSociety || (existingSoc && existingSoc !== flatSocietyId)) {
        return { ok: false as const, error: "This email is already registered under another society." };
      }
      if (!createdNewAuth && (!existingRole || extractRole(existingRole) === "resident")) {
        const allFlats = await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId).catch(() => []);
        const hasOtherFlat = allFlats.some((f) => f["resident_user_id"] === residentId && f["id"] !== data.flatId);
        if (!hasOtherFlat) {
          if (useAdminRestPath) {
            await adminUpdateAuthPassword(residentId, data.password);
          } else {
            await manageFirebaseAuthUser(context.firebaseToken, {
              action: "update",
              uid: residentId,
              password: data.password,
            });
          }
          linkedExisting = false;
        }
      }
      if (!existingRole) {
        const rolePayload = {
          role: "resident",
          society_id: flatSocietyId,
          must_change_password: true,
          created_at: new Date().toISOString(),
        };
        if (useAdminRestPath) await adminFsPatchDoc(`user_roles/${residentId}`, rolePayload);
        else await fsPatchDoc(context.firebaseToken, `user_roles/${residentId}`, rolePayload);
        await adminAuthSetCustomClaims(residentId, { role: "resident", society_id: flatSocietyId }).catch(() => {});
      }
      const flatPatch = {
        resident_user_id: residentId,
        owner_email: email,
        updated_at: new Date().toISOString(),
      };
      if (useAdminRestPath) await adminFsPatchDoc(`flats/${data.flatId}`, flatPatch);
      else await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, flatPatch);
    } catch (err) {
      if (createdNewAuth) {
        if (useAdminRestPath) await adminDeleteAuthUser(residentId).catch(() => {});
        else await manageFirebaseAuthUser(context.firebaseToken, { action: "rollback", uid: residentId }).catch(() => {});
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
    const [caller, reg] = await Promise.all([
      requireRegistrationManager(context.firebaseToken, context.userId),
      fsGetDoc(context.firebaseToken, `flat_registrations/${data.id}`),
    ]);
    if (!reg) throw new Error("Submission not found.");
    if (reg["status"] === "imported") throw new Error("This submission has already been imported.");
    if (reg["status"] === "importing") throw new Error("This flat is already being added. Please wait a moment.");

    const now = new Date().toISOString();
    const flatNumber = String(reg["flat_number"] ?? "").trim();
    const societyId = String(reg["society_id"] ?? "s1");
    if ((caller.role === "president" || caller.role === "secretary") && !belongsToSociety(societyId, caller.societyId)) {
      throw new Error("This submission belongs to another society.");
    }
    await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
      status: "importing",
      updated_at: now,
    });

    // Secretaries lack direct Firebase Auth Cloud Function & `user_roles` client write access, so use worker admin REST.
    const useAdminRestPath = caller.role === "secretary";
    const lookupAuthByEmail = async (email: string) => {
      try {
        return await lookupFirebaseAuthUser(context.firebaseToken, { email });
      } catch (err) {
        if (useAdminRestPath) return adminLookupUserByEmail(email);
        throw err;
      }
    };
    const createAuthWithPassword = async (uid: string, email: string, password: string): Promise<boolean> => {
      if (useAdminRestPath) {
        await adminCreateAuthUser({ uid, email, password });
        return true;
      }
      const res = await manageFirebaseAuthUser(context.firebaseToken, {
        action: "create",
        uid,
        email,
        password,
      });
      return res.created !== false;
    };
    const updateAuthPassword = async (uid: string, password: string) => {
      if (useAdminRestPath) {
        await adminUpdateAuthPassword(uid, password);
      } else {
        await manageFirebaseAuthUser(context.firebaseToken, {
          action: "update",
          uid,
          password,
        });
      }
    };
    const readUserRole = async (uid: string, createdNew: boolean) => {
      if (useAdminRestPath) {
        const roleDoc = createdNew ? null : await adminFsGetDoc(`user_roles/${uid}`);
        return { roleDoc, crossSociety: false };
      }
      return fsGetTargetUserRole(context.firebaseToken, uid, createdNew);
    };
    const writeUserRole = async (uid: string, payload: Record<string, unknown>) => {
      if (useAdminRestPath) await adminFsPatchDoc(`user_roles/${uid}`, payload);
      else await fsPatchDoc(context.firebaseToken, `user_roles/${uid}`, payload);
    };
    const patchFlatRecord = async (targetFlatId: string, fields: Record<string, unknown>) => {
      if (useAdminRestPath) await adminFsPatchDoc(`flats/${targetFlatId}`, fields);
      else await fsPatchDoc(context.firebaseToken, `flats/${targetFlatId}`, fields);
    };

    const ownerEmail = typeof reg["owner_email"] === "string" ? reg["owner_email"].trim().toLowerCase() : "";
    const occupancy = String(reg["occupancy"] ?? "owner");
    const membersCount = parseMembersCount(reg["members_count"]);
    const tenantEmail =
      occupancy === "rented" && typeof reg["tenant_email"] === "string"
        ? reg["tenant_email"].trim().toLowerCase()
        : "";
    const tenantPhone = occupancy === "rented" ? String(reg["tenant_phone"] ?? "").trim() : "";

    const [allFlats, limit] = await Promise.all([
      fsQueryEqual(context.firebaseToken, "flats", "society_id", societyId),
      getSocietyFlatLimit(context.firebaseToken, societyId),
    ]);
    const flat = allFlats.find(
      (f) =>
        belongsToSociety(f["society_id"], societyId) &&
        normalizeFlatKey(f["flat_number"]) === normalizeFlatKey(flatNumber),
    );
    if (flat) {
      await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
        status: "pending",
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      throw new Error(
        `Duplicate flat: Flat ${flatNumber} already exists in Flats & Residents. Reject this duplicate submission instead.`,
      );
    }
    if (limit !== null) {
      const societyFlats = allFlats.filter((f) => belongsToSociety(f["society_id"], societyId));
      if (societyFlats.length >= limit) {
        await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
          status: "pending",
          updated_at: new Date().toISOString(),
        }).catch(() => {});
        throw new Error(`Flat limit reached (${limit} flats). Ask Admin to increase total flats.`);
      }
    }
    let flatId = "";
    try {
      flatId = await fsAddDoc(context.firebaseToken, "flats", {
        society_id: societyId,
        flat_number: flatNumber,
        floor: reg["floor"] ?? null,
        resident_name: String(reg["owner_name"] ?? ""),
        mobile: String(reg["mobile"] ?? ""),
        owner_email: ownerEmail || null,
        occupancy,
        members_count: membersCount,
        tenant_name: reg["tenant_name"] ?? null,
        tenant_phone: reg["tenant_phone"] ?? null,
        tenant_email: tenantEmail || null,
        parking_slot: reg["parking_slot"] ?? null,
        vehicle_type: reg["vehicle_type"] ?? "none",
        vehicle_numbers: reg["vehicle_numbers"] ?? null,
        house_tax_number: reg["house_tax_number"] ?? null,
        aadhaar_number: reg["aadhaar_number"] ?? null,
        ...(typeof reg["aadhaar_last4"] === "string" ? { aadhaar_last4: reg["aadhaar_last4"] } : {}),
        ...(typeof reg["aadhaar_encrypted"] === "string" ? { aadhaar_encrypted: reg["aadhaar_encrypted"] } : {}),
        billing_start: now.slice(0, 7),
        resident_user_id: null,
        created_at: now,
        updated_at: now,
      });
    } catch (err) {
      await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
        status: "pending",
        updated_at: new Date().toISOString(),
      }).catch(() => {});
      throw err;
    }
    await fsPatchDoc(context.firebaseToken, `flat_registrations/${data.id}`, {
      status: "imported",
      updated_at: now,
    });

    // Step 1: Provision or link Owner login.
    let loginStatus: "no-email" | "exists" | "failed" | "linked-existing" | "created" = "no-email";
    let loginError: string | undefined;
    let resolvedOwnerUid: string | null = null;
    if (ownerEmail) {
      const mobilePassword = String(reg["mobile"] ?? "").trim();
      let userId: string | null = null;
      try {
        const existing = await lookupAuthByEmail(ownerEmail);
        userId = existing?.uid ?? null;
      } catch (lookupErr) {
        loginStatus = "failed";
        loginError = lookupErr instanceof Error ? `Flat added, but email lookup failed: ${lookupErr.message}` : "Flat added, but email lookup failed.";
      }
      let createdNewAuth = false;
      if (loginStatus !== "failed" && !userId) {
        userId = crypto.randomUUID();
        try {
          createdNewAuth = await createAuthWithPassword(userId, ownerEmail, mobilePassword);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "";
          console.error("Firebase registration account provisioning failed", error);
          loginStatus = "failed";
          loginError = /weak|guess|pwned|common/i.test(msg)
            ? "Flat added, but the mobile number is too common to use as a password. Use Create login to set another password."
            : `Flat added, but its Firebase login could not be created${msg ? `: ${msg}` : "."}`;
        }
      }
      if (loginStatus !== "failed" && userId) {
        const { roleDoc: existingRole, crossSociety } = await readUserRole(userId, createdNewAuth);
        const existingSoc = typeof existingRole?.["society_id"] === "string" ? existingRole["society_id"].trim() : "";
        if (crossSociety || (existingSoc && existingSoc !== societyId)) {
          loginStatus = "failed";
          loginError = "Flat added, but this email already belongs to another society.";
        } else {
          let usedExistingPassword = false;
          if (!createdNewAuth) {
            const hasOtherFlat = allFlats.some((f) => f["resident_user_id"] === userId && f["id"] !== flatId);
            if (!hasOtherFlat && (!existingRole || extractRole(existingRole) === "resident") && mobilePassword.length >= 6) {
              try {
                await updateAuthPassword(userId, mobilePassword);
              } catch {
                usedExistingPassword = true;
              }
            } else {
              usedExistingPassword = true;
            }
          }
          if (!existingRole) {
            await writeUserRole(userId, {
              role: "resident",
              society_id: societyId,
              must_change_password: true,
              created_at: now,
            });
            await adminAuthSetCustomClaims(userId, { role: "resident", society_id: societyId }).catch(() => {});
          }
          await patchFlatRecord(flatId, { resident_user_id: userId, updated_at: now });
          resolvedOwnerUid = userId;
          loginStatus = usedExistingPassword ? "linked-existing" : "created";
        }
      }
    }

    // Step 2: If rented with a tenant email, auto-provision isolated tenant login (mobile as initial password).
    type TenantLoginOutcome = "none" | "exists" | "failed" | "linked-existing" | "created";
    let tenantLogin: TenantLoginOutcome = "none";
    let tenantError: string | undefined;

    if (occupancy === "rented" && tenantEmail) {
      if (flat?.["tenant_user_id"]) {
        tenantLogin = "exists";
      } else if (tenantEmail === ownerEmail) {
        tenantLogin = "failed";
        tenantError = "Tenant email matches owner email, so a separate tenant login could not be created.";
      } else if (tenantPhone.length < 6) {
        tenantLogin = "failed";
        tenantError = "Tenant mobile number (min 6 digits) is needed to auto-create the tenant login. Use Manage login or My Tenants.";
      } else {
        let tenantUid: string | null = null;
        try {
          const existingTenant = await lookupAuthByEmail(tenantEmail);
          tenantUid = existingTenant?.uid ?? null;
        } catch {
          tenantUid = null;
        }
        let createdNewTenantAuth = false;
        if (!tenantUid) {
          tenantUid = crypto.randomUUID();
          try {
            createdNewTenantAuth = await createAuthWithPassword(tenantUid, tenantEmail, tenantPhone);
          } catch (error) {
            const msg = error instanceof Error ? error.message : "";
            tenantLogin = "failed";
            tenantError = /weak|guess|pwned|common/i.test(msg)
              ? "Tenant mobile number is too common to use as a password. Use Manage login or My Tenants to set a tenant password."
              : "Tenant Firebase login could not be created.";
          }
        }

        if (tenantLogin !== "failed" && tenantUid) {
          const { roleDoc: tenantRole, crossSociety: tenantCross } = await readUserRole(tenantUid, createdNewTenantAuth);
          const tenantSoc = typeof tenantRole?.["society_id"] === "string" ? tenantRole["society_id"].trim() : "";
          const isOwnerOnSociety =
            resolvedOwnerUid === tenantUid || allFlats.some((f) => f["resident_user_id"] === tenantUid);

          if (tenantCross || (tenantSoc && tenantSoc !== societyId)) {
            tenantLogin = "failed";
            tenantError = "Tenant email already belongs to another society.";
          } else if (tenantRole && extractRole(tenantRole) !== "resident") {
            tenantLogin = "failed";
            tenantError = "Tenant email belongs to a committee or admin account.";
          } else if (isOwnerOnSociety) {
            tenantLogin = "failed";
            tenantError = "Tenant email is already linked as a flat owner.";
          } else {
            let usedExistingTenantPassword = false;
            if (!createdNewTenantAuth) {
              const hasOtherTenantFlat = allFlats.some(
                (f) => f["tenant_user_id"] === tenantUid && f["id"] !== flatId,
              );
              if (!hasOtherTenantFlat) {
                try {
                  await updateAuthPassword(tenantUid, tenantPhone);
                } catch {
                  usedExistingTenantPassword = true;
                }
              } else {
                usedExistingTenantPassword = true;
              }
            }
            if (!tenantRole) {
              await writeUserRole(tenantUid, {
                role: "resident",
                roles: ["resident"],
                society_id: societyId,
                must_change_password: true,
                created_at: now,
              });
              await adminAuthSetCustomClaims(tenantUid, { role: "resident", society_id: societyId }).catch(() => {});
            }
            await patchFlatRecord(flatId, {
              occupancy: "rented",
              tenant_user_id: tenantUid,
              tenant_email: tenantEmail,
              ...(tenantPhone ? { tenant_phone: tenantPhone } : {}),
              updated_at: now,
            });
            tenantLogin = usedExistingTenantPassword ? "linked-existing" : "created";
          }
        }
      }
    }

    return {
      ok: true as const,
      flatExisted: Boolean(flat),
      login: loginStatus,
      ...(ownerEmail ? { email: ownerEmail } : {}),
      ...(loginError ? { error: loginError } : {}),
      tenantLogin,
      ...(tenantEmail ? { tenantEmail } : {}),
      ...(tenantError ? { tenantError } : {}),
    };
  });

const tenantLoginSchema = z.object({
  flatId: z.string().min(1),
  action: z.enum(["link", "unlink"]).default("link"),
  email: z.string().email().optional(),
  password: z.string().min(6).optional(),
  mustChangePassword: z.boolean().optional(),
  tenantName: z.string().optional(),
  tenantPhone: z.string().optional(),
});

/** Links or removes an isolated per-flat tenant login (`tenant_user_id`) by committee admin/president or the verified flat owner. */
export const manageTenantLogin = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => tenantLoginSchema.parse(data))
  .handler(async ({ data, context }) => {
    const caller = await getCallerInfo(context.firebaseToken, context.userId);
    const flat = await fsGetDoc(context.firebaseToken, `flats/${data.flatId}`);
    if (!flat) return { ok: false as const, error: "Flat not found." };
    const flatSocietyId = String(flat["society_id"] ?? caller.societyId ?? "s1");

    const access = resolveTenantLoginCallerAccess({
      callerRole: caller.role,
      callerSocietyId: caller.societyId,
      callerUserId: context.userId,
      flatSocietyId,
      flatResidentUserId: flat["resident_user_id"],
    });
    if (!access.allowed) {
      return { ok: false as const, error: "Only the flat owner or committee admin can manage tenant logins." };
    }

    const now = new Date().toISOString();
    const useOwnerAdminPath = !access.isCommitteeManager;
    const patchFlatDoc = async (fields: Record<string, unknown>) => {
      if (useOwnerAdminPath) await adminFsPatchDoc(`flats/${data.flatId}`, fields);
      else await fsPatchDoc(context.firebaseToken, `flats/${data.flatId}`, fields);
    };

    if (data.action === "unlink") {
      await patchFlatDoc({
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

    let existing: { uid: string; email: string | null } | null = null;
    try {
      existing = useOwnerAdminPath
        ? await adminLookupUserByEmail(email)
        : await lookupFirebaseAuthUser(context.firebaseToken, { email });
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : "Could not look up the tenant email.",
      };
    }

    let tenantUid = existing?.uid ?? null;
    let linkedExisting = Boolean(tenantUid);
    let createdNewAuth = false;

    if (!tenantUid) {
      tenantUid = crypto.randomUUID();
      try {
        if (useOwnerAdminPath) {
          await adminCreateAuthUser({ uid: tenantUid, email, password });
          createdNewAuth = true;
          linkedExisting = false;
        } else {
          const result = await manageFirebaseAuthUser(context.firebaseToken, {
            action: "create",
            uid: tenantUid,
            email,
            password,
          });
          linkedExisting = result.created === false;
          createdNewAuth = result.created !== false;
        }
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
      let existingRole: Record<string, unknown> | null = null;
      let crossSociety = false;
      if (useOwnerAdminPath) {
        existingRole = createdNewAuth ? null : await adminFsGetDoc(`user_roles/${tenantUid}`);
      } else {
        const res = await fsGetTargetUserRole(context.firebaseToken, tenantUid, createdNewAuth);
        existingRole = res.roleDoc;
        crossSociety = res.crossSociety;
      }

      const allFlats = useOwnerAdminPath
        ? await adminFsQueryEqual("flats", "society_id", flatSocietyId).catch(() => [])
        : await fsQueryEqual(context.firebaseToken, "flats", "society_id", flatSocietyId).catch(() => []);

      const check = validateTenantLinkTarget({
        isCommitteeManager: access.isCommitteeManager,
        callerUserId: context.userId,
        flatId: data.flatId,
        flatSocietyId,
        currentFlatTenantUserId: flat["tenant_user_id"],
        tenantUid,
        createdNewAuth,
        crossSociety,
        existingRoleDoc: existingRole,
        societyFlats: allFlats,
      });

      if (!check.ok) {
        return { ok: false as const, error: check.error ?? "Could not link tenant login to flat." };
      }

      linkedExisting = check.linkedExisting;
      if (check.shouldUpdatePassword) {
        if (useOwnerAdminPath) {
          await adminUpdateAuthPassword(tenantUid, password);
        } else {
          await manageFirebaseAuthUser(context.firebaseToken, {
            action: "update",
            uid: tenantUid,
            password,
          });
        }
        linkedExisting = false;
      }

      if (!existingRole) {
        const rolePayload = {
          role: "resident",
          roles: ["resident"],
          society_id: flatSocietyId,
          must_change_password: data.mustChangePassword ?? true,
          created_at: now,
        };
        if (useOwnerAdminPath) {
          await adminFsPatchDoc(`user_roles/${tenantUid}`, rolePayload);
        } else {
          await fsPatchDoc(context.firebaseToken, `user_roles/${tenantUid}`, rolePayload);
        }
        await adminAuthSetCustomClaims(tenantUid, { role: "resident", society_id: flatSocietyId }).catch(() => {});
      }

      await patchFlatDoc({
        occupancy: "rented",
        tenant_user_id: tenantUid,
        tenant_email: email,
        ...(data.tenantName !== undefined ? { tenant_name: data.tenantName.trim() || null } : {}),
        ...(data.tenantPhone !== undefined ? { tenant_phone: data.tenantPhone.trim() || null } : {}),
        updated_at: now,
      });
    } catch (err) {
      if (createdNewAuth) {
        if (useOwnerAdminPath) {
          await adminDeleteAuthUser(tenantUid).catch(() => {});
        } else {
          await manageFirebaseAuthUser(context.firebaseToken, { action: "rollback", uid: tenantUid }).catch(() => {});
        }
      }
      return { ok: false as const, error: err instanceof Error ? err.message : "Could not link tenant login to flat." };
    }
    return { ok: true as const, email, linkedExisting };
  });

/**
 * Verifies the caller's Firebase Auth email and auto-links any unlinked flats
 * in their society whose `owner_email` matches, including committee members' own flats.
 */
export const syncMyFlatLinks = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    try {
      const [roleDoc, verifiedEmail] = await Promise.all([
        adminFsGetDoc(`user_roles/${context.userId}`).catch(() =>
          fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`).catch(() => null),
        ),
        adminLookupUserEmail(context.userId),
      ]);
      const societyId =
        typeof roleDoc?.["society_id"] === "string" && roleDoc["society_id"].trim()
          ? roleDoc["society_id"].trim()
          : null;
      if (!societyId || !verifiedEmail) {
        return { linked: 0, flatIds: [] as string[] };
      }
      const flatIds = await linkUnlinkedFlatsForUser({
        userId: context.userId,
        verifiedEmail,
        societyId,
      });
      return { linked: flatIds.length, flatIds };
    } catch {
      return { linked: 0, flatIds: [] as string[] };
    }
  });

/** Public boolean duplicate-flat check for `/onboard/$slug` — returns only `{ duplicate, reason }`, zero PII. */
export const checkFlatRegistrationDuplicate = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ societyId: z.string().min(1), flatNumber: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const key = normalizeFlatKey(data.flatNumber);
    if (!key) return { duplicate: false as const, reason: null };
    try {
      const [flatDocs, regDocs] = await Promise.all([
        adminFsQueryEqual("flats", "society_id", data.societyId).catch(() => []),
        adminFsQueryEqual("flat_registrations", "society_id", data.societyId).catch(() => []),
      ]);
      if (flatDocs.some((f) => belongsToSociety(f["society_id"], data.societyId) && normalizeFlatKey(f["flat_number"]) === key)) {
        return { duplicate: true as const, reason: "registered" as const };
      }
      if (
        regDocs.some(
          (r) =>
            belongsToSociety(r["society_id"], data.societyId) &&
            (r["status"] === "pending" || r["status"] === "imported") &&
            normalizeFlatKey(r["flat_number"]) === key,
        )
      ) {
        return { duplicate: true as const, reason: "pending" as const };
      }
    } catch {
      // Fail open only on transient lookup errors; committee approval still enforces uniqueness.
    }
    return { duplicate: false as const, reason: null };
  });
