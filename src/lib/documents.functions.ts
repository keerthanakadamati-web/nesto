import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";

const schema = z.object({
  url: z.string().url(),
});

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const fetchStoredDocument = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data }) => {
    const parsed = new URL(data.url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "firebasestorage.googleapis.com") {
      throw new Error("Unsupported document URL.");
    }
    const res = await fetch(data.url);
    if (!res.ok) {
      throw new Error(`Document fetch failed (${res.status}).`);
    }
    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const bytes = new Uint8Array(await res.arrayBuffer());
    return {
      base64: bytesToBase64(bytes),
      contentType,
    };
  });
