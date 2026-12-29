export const ENCRYPTED_PREFIX = "enc:v1:";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function importAesKey(base64Key: string, usage: KeyUsage[]): Promise<CryptoKey> {
  const raw = fromBase64(base64Key.trim());
  if (raw.byteLength !== 32) {
    throw new Error("Invalid AES-256 key length.");
  }
  return crypto.subtle.importKey("raw", toArrayBuffer(raw), { name: "AES-GCM" }, false, usage);
}

export function isEncryptedPayload(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(ENCRYPTED_PREFIX);
}

/** Encrypts a UTF-8 string using AES-256-GCM with a fresh 96-bit random IV. */
export async function encryptTextWithKey(plaintext: string, base64Key: string): Promise<string> {
  const key = await importAesKey(base64Key, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded),
  );
  return `${ENCRYPTED_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

/** Decrypts an `enc:v1:<iv>:<ciphertext>` payload, passing through legacy plaintext unchanged. */
export async function decryptTextWithKey(payload: string, base64Key: string): Promise<string> {
  if (!isEncryptedPayload(payload)) return payload;
  const body = payload.slice(ENCRYPTED_PREFIX.length);
  const sep = body.indexOf(":");
  if (sep <= 0) throw new Error("Malformed encrypted payload.");
  const iv = fromBase64(body.slice(0, sep));
  const cipher = fromBase64(body.slice(sep + 1));
  const key = await importAesKey(base64Key, ["decrypt"]);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(cipher),
  );
  return new TextDecoder().decode(plainBuf);
}

/** Formats Aadhaar consistently as masked `XXXX XXXX 1234` from either plaintext, masked, or last-4 value. */
export function formatMaskedAadhaar(
  value: string | null | undefined,
  last4Fallback?: string | null,
): string | null {
  const cleanFallback = (last4Fallback ?? "").replace(/\D/g, "").slice(-4);
  if (cleanFallback.length === 4) {
    return `XXXX XXXX ${cleanFallback}`;
  }
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length >= 4) {
    return `XXXX XXXX ${digits.slice(-4)}`;
  }
  return null;
}
