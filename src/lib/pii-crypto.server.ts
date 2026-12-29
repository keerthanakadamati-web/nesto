import { decryptTextWithKey, encryptTextWithKey } from "./pii-crypto";

export type EncryptionScope = "pii" | "aadhaar";

function resolveMasterSecret(): string {
  const secret = process.env["ENCRYPTION_MASTER_KEY"] || process.env["VAPID_SEED"];
  if (!secret || !secret.trim()) {
    throw new Error("Encryption master key is not configured.");
  }
  return secret.trim();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/** Derives an isolated 256-bit AES-GCM key scoped to one society and data tier (`pii` or `aadhaar`). */
export async function deriveSocietyDataKeyBase64(
  societyId: string,
  scope: EncryptionScope,
): Promise<string> {
  const normalizedSoc = societyId.trim() || "s1";
  const secretBytes = new TextEncoder().encode(resolveMasterSecret());
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const infoBytes = new TextEncoder().encode(`sadan-e2ee-v1:${scope}:${normalizedSoc}`);
  const derived = await crypto.subtle.sign("HMAC", hmacKey, infoBytes);
  return bytesToBase64(new Uint8Array(derived));
}

export async function sealSensitiveText(
  plaintext: string,
  societyId: string,
  scope: EncryptionScope,
): Promise<string> {
  const key = await deriveSocietyDataKeyBase64(societyId, scope);
  return encryptTextWithKey(plaintext, key);
}

export async function unsealSensitiveText(
  payload: string,
  societyId: string,
  scope: EncryptionScope,
): Promise<string> {
  const key = await deriveSocietyDataKeyBase64(societyId, scope);
  return decryptTextWithKey(payload, key);
}
