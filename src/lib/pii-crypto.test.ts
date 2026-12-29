import { describe, expect, it } from "vitest";
import {
  decryptTextWithKey,
  encryptTextWithKey,
  ENCRYPTED_PREFIX,
  formatMaskedAadhaar,
  isEncryptedPayload,
} from "./pii-crypto";

function sampleKeyBase64(): string {
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) raw[i] = i + 1;
  let bin = "";
  for (const b of raw) bin += String.fromCharCode(b);
  return btoa(bin);
}

describe("AES-256-GCM PII crypto helpers", () => {
  it("encrypts with random IVs and round-trips cleanly", async () => {
    const key = sampleKeyBase64();
    const a = await encryptTextWithKey("412345678901", key);
    const b = await encryptTextWithKey("412345678901", key);

    expect(a.startsWith(ENCRYPTED_PREFIX)).toBe(true);
    expect(isEncryptedPayload(a)).toBe(true);
    expect(a).not.toBe(b);

    expect(await decryptTextWithKey(a, key)).toBe("412345678901");
    expect(await decryptTextWithKey(b, key)).toBe("412345678901");
  });

  it("passes through legacy unencrypted strings without failing", async () => {
    const key = sampleKeyBase64();
    expect(isEncryptedPayload("412345678901")).toBe(false);
    expect(await decryptTextWithKey("412345678901", key)).toBe("412345678901");
  });

  it("rejects tampered ciphertext", async () => {
    const key = sampleKeyBase64();
    const enc = await encryptTextWithKey("Committee secret note", key);
    const broken = `${enc.slice(0, -4)}AAAA`;
    await expect(decryptTextWithKey(broken, key)).rejects.toThrow();
  });

  it("formats masked Aadhaar cleanly from raw, masked, or last-4", () => {
    expect(formatMaskedAadhaar("412345678901")).toBe("XXXX XXXX 8901");
    expect(formatMaskedAadhaar("XXXX XXXX 8901")).toBe("XXXX XXXX 8901");
    expect(formatMaskedAadhaar(null, "4321")).toBe("XXXX XXXX 4321");
    expect(formatMaskedAadhaar("")).toBeNull();
  });
});
