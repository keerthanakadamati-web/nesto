import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  adminFsCreateDoc,
  adminFsGetDoc,
  adminFsListCollection,
  adminFsPatchDoc,
  adminFsQueryEqual,
} from "@/integrations/firebase/admin-rest.server";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { isEncryptedPayload, formatMaskedAadhaar } from "@/lib/pii-crypto";
import { deriveSocietyDataKeyBase64, sealSensitiveText, unsealSensitiveText } from "@/lib/pii-crypto.server";
import { extractRole } from "@/lib/society-scope";

function extractSocietyId(roleDoc: Record<string, unknown> | null | undefined): string | null {
  const sid = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"].trim() : "";
  return sid || null;
}

/** Public server helper used during self-onboarding so full 12-digit Aadhaar never touches Firestore in plaintext. */
export const sealOnboardAadhaar = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      societyId: z.string().trim().min(1),
      aadhaar: z.string().trim().min(12).max(20),
    }),
  )
  .handler(async ({ data }) => {
    const digits = data.aadhaar.replace(/\D/g, "");
    if (!/^\d{12}$/.test(digits)) {
      throw new Error("Aadhaar number must be exactly 12 digits.");
    }
    const soc = await adminFsGetDoc(`societies/${data.societyId}`).catch(() => null);
    if (!soc) {
      throw new Error("Society not found.");
    }
    const last4 = digits.slice(-4);
    const masked = `XXXX XXXX ${last4}`;
    const aadhaar_encrypted = await sealSensitiveText(digits, data.societyId, "aadhaar");
    return {
      aadhaar_last4: last4,
      masked,
      aadhaar_encrypted,
    };
  });

/** Returns society-scoped encryption keys to authenticated members; full Aadhaar key stays Admin/President-only. */
export const getSocietyEncryptionKeys = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator(
    z.object({
      societyId: z.string().trim().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    const role = extractRole(roleDoc);
    const userSocId = extractSocietyId(roleDoc);
    const targetSocietyId = (role === "admin" && data.societyId) ? data.societyId : userSocId;
    if (!targetSocietyId) {
      throw new Error("No society linked to this account.");
    }
    if (role !== "admin" && userSocId !== targetSocietyId) {
      throw new Error("Forbidden: cross-society key access denied.");
    }
    const isCommittee =
      role === "admin" || role === "president" || role === "secretary" || role === "treasurer";
    const piiKey = isCommittee
      ? await deriveSocietyDataKeyBase64(targetSocietyId, "pii")
      : null;
    const aadhaarKey =
      role === "admin" || role === "president"
        ? await deriveSocietyDataKeyBase64(targetSocietyId, "aadhaar")
        : null;
    return { societyId: targetSocietyId, piiKey, aadhaarKey };
  });

/** Decrypts flat Aadhaar records strictly for President/Admin of that society and logs an audit event. */
export const revealSocietyAadhaarBatch = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator(
    z.object({
      societyId: z.string().trim().min(1),
    }),
  )
  .handler(async ({ data, context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    const role = extractRole(roleDoc);
    const userSocId = extractSocietyId(roleDoc);
    if (role !== "president" && role !== "admin") {
      throw new Error("Only the society President or Admin can reveal full Aadhaar numbers.");
    }
    if (role !== "admin" && userSocId !== data.societyId) {
      throw new Error("Forbidden: cannot access another society.");
    }

    const flats = await adminFsQueryEqual("flats", "society_id", data.societyId).catch(() => []);
    const map: Record<string, string> = {};
    for (const flat of flats) {
      const id = String(flat["id"] ?? "");
      if (!id) continue;
      const enc = typeof flat["aadhaar_encrypted"] === "string" ? flat["aadhaar_encrypted"] : null;
      const raw = typeof flat["aadhaar_number"] === "string" ? flat["aadhaar_number"] : null;
      if (enc && isEncryptedPayload(enc)) {
        try {
          map[id] = await unsealSensitiveText(enc, data.societyId, "aadhaar");
          continue;
        } catch {
          // fallback if key mismatch
        }
      }
      if (raw && !raw.startsWith("X")) {
        map[id] = raw;
      }
    }

    await adminFsCreateDoc("security_events", crypto.randomUUID(), {
      event_type: "aadhaar_revealed",
      severity: "warn",
      society_id: data.societyId,
      actor_uid: context.userId,
      actor_role: role,
      target_hint: `${Object.keys(map).length} flats`,
      ip_hash: null,
      country: null,
      user_agent: null,
      detail: `${role} revealed full Aadhaar for ${Object.keys(map).length} flats`,
      created_at: new Date().toISOString(),
    }).catch(() => {});

    return { aadhaarByFlatId: map };
  });

/** Admin/President migration helper: encrypts any legacy plaintext Aadhaar values across flats and pending registrations. */
export const migrateSocietyAadhaarEncryption = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator(
    z.object({
      societyId: z.string().trim().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    const role = extractRole(roleDoc);
    const userSocId = extractSocietyId(roleDoc);
    if (role !== "admin" && role !== "president") {
      throw new Error("Only President or Admin can run encryption migration.");
    }
    const targetSocietyId = role === "admin" ? (data.societyId?.trim() || null) : userSocId;

    const allFlats = targetSocietyId
      ? await adminFsQueryEqual("flats", "society_id", targetSocietyId).catch(() => [])
      : await adminFsListCollection("flats").catch(() => []);

    let migratedFlats = 0;
    for (const flat of allFlats) {
      const id = String(flat["id"] ?? "");
      const soc = typeof flat["society_id"] === "string" ? flat["society_id"] : "s1";
      const raw = typeof flat["aadhaar_number"] === "string" ? flat["aadhaar_number"].replace(/\D/g, "") : "";
      const hasEnc = isEncryptedPayload(flat["aadhaar_encrypted"]);
      if (id && /^\d{12}$/.test(raw) && !hasEnc) {
        const enc = await sealSensitiveText(raw, soc, "aadhaar");
        const masked = formatMaskedAadhaar(raw) ?? `XXXX XXXX ${raw.slice(-4)}`;
        await adminFsPatchDoc(`flats/${id}`, {
          aadhaar_encrypted: enc,
          aadhaar_number: masked,
          aadhaar_last4: raw.slice(-4),
          updated_at: new Date().toISOString(),
        });
        migratedFlats += 1;
      }
    }

    const allRegs = targetSocietyId
      ? await adminFsQueryEqual("flat_registrations", "society_id", targetSocietyId).catch(() => [])
      : await adminFsListCollection("flat_registrations").catch(() => []);

    let migratedRegistrations = 0;
    for (const reg of allRegs) {
      const id = String(reg["id"] ?? "");
      const soc = typeof reg["society_id"] === "string" ? reg["society_id"] : "s1";
      const raw = typeof reg["aadhaar_number"] === "string" ? reg["aadhaar_number"].replace(/\D/g, "") : "";
      const hasEnc = isEncryptedPayload(reg["aadhaar_encrypted"]);
      if (id && /^\d{12}$/.test(raw) && !hasEnc) {
        const enc = await sealSensitiveText(raw, soc, "aadhaar");
        const masked = formatMaskedAadhaar(raw) ?? `XXXX XXXX ${raw.slice(-4)}`;
        await adminFsPatchDoc(`flat_registrations/${id}`, {
          aadhaar_encrypted: enc,
          aadhaar_number: masked,
          aadhaar_last4: raw.slice(-4),
          updated_at: new Date().toISOString(),
        });
        migratedRegistrations += 1;
      }
    }

    return { migratedFlats, migratedRegistrations };
  });
