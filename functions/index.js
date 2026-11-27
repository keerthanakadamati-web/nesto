import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";

const PROJECT_ID = "nestin-dc3c1";
const BUCKET_NAME = `${PROJECT_ID}.firebasestorage.app`;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MIME_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCREENSHOT_PATH_PATTERN = /^firebase\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp)$/i;

const supabaseUrl = defineString("SUPABASE_URL");
const supabasePublishableKey = defineString("SUPABASE_PUBLISHABLE_KEY");

initializeApp({ storageBucket: BUCKET_NAME });
const bucket = getStorage().bucket();

function responseError(res, status, message) {
  return res.status(status).json({ error: message });
}

function baseSupabaseUrl() {
  return supabaseUrl.value().replace(/\/+$/, "");
}

async function authenticate(req) {
  const authorization = req.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) return null;

  const accessToken = match[1];
  const authResponse = await fetch(`${baseSupabaseUrl()}/auth/v1/user`, {
    headers: {
      apikey: supabasePublishableKey.value(),
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(5000),
  });
  if (authResponse.status === 401 || authResponse.status === 403) return null;
  if (!authResponse.ok) throw new Error(`Supabase auth returned ${authResponse.status}`);

  const user = await authResponse.json();
  if (!UUID_PATTERN.test(user?.id ?? "")) return null;

  const rolesUrl = new URL(`${baseSupabaseUrl()}/rest/v1/user_roles`);
  rolesUrl.searchParams.set("select", "role");
  rolesUrl.searchParams.set("user_id", `eq.${user.id}`);
  const rolesResponse = await fetch(rolesUrl, {
    headers: {
      apikey: supabasePublishableKey.value(),
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(5000),
  });
  if (!rolesResponse.ok) throw new Error(`Supabase role lookup returned ${rolesResponse.status}`);

  const roleRows = await rolesResponse.json();
  if (!Array.isArray(roleRows))
    throw new Error("Supabase role lookup returned an invalid response");
  return { userId: user.id, roles: new Set(roleRows.map((row) => row.role)) };
}

function parseScreenshotPath(path) {
  if (typeof path !== "string") return null;
  const match = SCREENSHOT_PATH_PATTERN.exec(path);
  if (!match) return null;
  return {
    userId: match[1],
    objectName: `support-screenshots/${match[1]}/${match[2]}.${match[3].toLowerCase()}`,
  };
}

function hasExpectedImageSignature(bytes, contentType) {
  if (contentType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (contentType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  return (
    contentType === "image/webp" &&
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}

async function handleUpload(req, res, identity) {
  if (!identity.roles.has("president") && !identity.roles.has("secretary")) {
    return responseError(
      res,
      403,
      "Only the President or Secretary can upload support screenshots.",
    );
  }

  const contentType = (req.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!MIME_TYPES.has(contentType))
    return responseError(res, 415, "Only JPG, PNG, and WEBP images are accepted.");

  const contentLength = Number(req.get("content-length") ?? 0);
  if (contentLength > MAX_UPLOAD_BYTES)
    return responseError(res, 413, "The screenshot must be 5 MB or smaller.");

  const bytes = req.rawBody;
  if (!Buffer.isBuffer(bytes) || bytes.length === 0)
    return responseError(res, 400, "The screenshot is empty or invalid.");
  if (bytes.length > MAX_UPLOAD_BYTES)
    return responseError(res, 413, "The screenshot must be 5 MB or smaller.");
  if (!hasExpectedImageSignature(bytes, contentType))
    return responseError(res, 415, "The image content does not match its file type.");

  const extension = MIME_TYPES.get(contentType);
  const objectName = `support-screenshots/${identity.userId}/${randomUUID()}.${extension}`;
  await bucket.file(objectName).save(bytes, {
    resumable: false,
    metadata: {
      contentType,
      cacheControl: "private, no-store",
    },
  });

  return res.status(201).json({ path: objectName.replace(/^support-screenshots\//, "firebase/") });
}

async function handleView(req, res, identity) {
  const screenshot = parseScreenshotPath(req.query.path);
  if (!screenshot) return responseError(res, 400, "The screenshot path is invalid.");
  if (screenshot.userId !== identity.userId && !identity.roles.has("admin")) {
    return responseError(res, 403, "You cannot view this screenshot.");
  }

  try {
    const [bytes] = await bucket.file(screenshot.objectName).download();
    const extension = screenshot.objectName.split(".").pop().toLowerCase();
    const contentType = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
    return res
      .status(200)
      .set("Content-Type", contentType)
      .set("Cache-Control", "private, no-store")
      .set("X-Content-Type-Options", "nosniff")
      .send(bytes);
  } catch (error) {
    if (error?.code === 404) return responseError(res, 404, "Screenshot not found.");
    throw error;
  }
}

async function handleDelete(req, res, identity) {
  if (!identity.roles.has("president") && !identity.roles.has("secretary")) {
    return responseError(
      res,
      403,
      "Only the President or Secretary can remove support screenshots.",
    );
  }

  const screenshot = parseScreenshotPath(req.query.path);
  if (!screenshot) return responseError(res, 400, "The screenshot path is invalid.");
  if (screenshot.userId !== identity.userId)
    return responseError(res, 403, "You cannot remove this screenshot.");

  await bucket.file(screenshot.objectName).delete({ ignoreNotFound: true });
  return res.status(204).end();
}

export const supportScreenshots = onRequest(
  { region: "us-central1", cors: true, maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    const action = req.query.action;
    const allowedMethod =
      (action === "upload" && req.method === "POST") ||
      (action === "view" && req.method === "GET") ||
      (action === "delete" && req.method === "DELETE");
    if (!allowedMethod) return responseError(res, 405, "Unsupported support screenshot request.");

    try {
      const identity = await authenticate(req);
      if (!identity) return responseError(res, 401, "A valid signed-in session is required.");

      if (action === "upload") return await handleUpload(req, res, identity);
      if (action === "view") return await handleView(req, res, identity);
      return await handleDelete(req, res, identity);
    } catch (error) {
      console.error("Support screenshot request failed.", { action, error });
      return responseError(res, 502, "The screenshot service is temporarily unavailable.");
    }
  },
);
