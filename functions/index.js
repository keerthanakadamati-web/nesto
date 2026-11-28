import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onRequest } from "firebase-functions/v2/https";

const PROJECT_ID = "nestin-dc3c1";
const BUCKET_NAME = `${PROJECT_ID}.firebasestorage.app`;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MIME_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const SCREENSHOT_PATH_PATTERN = /^firebase\/([^/]+)\/([0-9a-f-]{36})\.(jpg|png|webp)$/i;

initializeApp({ storageBucket: BUCKET_NAME });
const bucket = getStorage().bucket();
const db = getFirestore();

function responseError(res, status, message) {
  return res.status(status).json({ error: message });
}

async function authenticate(req) {
  const authorization = req.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) return null;

  const accessToken = match[1];
  let decoded;
  try {
    decoded = await getAuth().verifyIdToken(accessToken);
  } catch (error) {
    if (error?.code?.startsWith("auth/")) return null;
    throw error;
  }
  if (!decoded?.uid) return null;

  const roles = new Set();
  const [byId, byField] = await Promise.all([
    db.collection("user_roles").doc(decoded.uid).get(),
    db.collection("user_roles").where("user_id", "==", decoded.uid).get(),
  ]);
  if (byId.exists && typeof byId.data()?.role === "string") {
    roles.add(byId.data().role);
  }
  for (const doc of byField.docs) {
    const r = doc.data()?.role;
    if (typeof r === "string") roles.add(r);
  }

  return {
    userId: decoded.uid,
    roles,
    accessToken,
  };
}

function validAuthUserInput(body) {
  return body !== null && typeof body === "object" && !Array.isArray(body)
    && typeof body.uid === "string" && body.uid.trim().length > 0 && body.uid.length <= 128;
}

async function syncFirebaseUserClaims(user) {
  if (user.customClaims?.role === "authenticated") return;
  await getAuth().setCustomUserClaims(user.uid, {
    ...user.customClaims,
    role: "authenticated",
  });
}

async function createFirebaseAuthUser(body) {
  if (!validAuthUserInput(body)
      || typeof body.email !== "string"
      || typeof body.password !== "string"
      || body.password.length < 6
      || body.password.length > 128) {
    return { status: 400, error: "A valid user ID, email and password are required." };
  }

  const email = body.email.trim().toLowerCase();
  if (!email.includes("@")) return { status: 400, error: "A valid email address is required." };

  try {
    const user = await getAuth().getUser(body.uid);
    if (user.email?.toLowerCase() !== email) {
      return { status: 409, error: "This account ID is already linked to a different email." };
    }
    await syncFirebaseUserClaims(user);
    return { status: 200, uid: user.uid, created: false };
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }

  try {
    const existing = await getAuth().getUserByEmail(email);
    if (existing.uid !== body.uid) {
      return { status: 409, error: "This email is already linked to a different account ID." };
    }
    await syncFirebaseUserClaims(existing);
    return { status: 200, uid: existing.uid, created: false };
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }

  try {
    const user = await getAuth().createUser({
      uid: body.uid,
      email,
      password: body.password,
      emailVerified: true,
    });
    await getAuth().setCustomUserClaims(user.uid, { role: "authenticated" });
    return { status: 201, uid: user.uid, created: true };
  } catch (error) {
    if (error?.code === "auth/weak-password" || error?.code === "auth/invalid-password") {
      return {
        status: 400,
        error: "This password is too common. Please use a stronger one.",
      };
    }
    if (error?.code === "auth/email-already-exists") {
      return { status: 409, error: "Another login already uses this email." };
    }
    throw error;
  }
}

async function lookupFirebaseAuthUser(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { status: 400, error: "A valid lookup query is required." };
  }
  try {
    if (typeof body.email === "string") {
      const email = body.email.trim().toLowerCase();
      if (!email.includes("@")) return { status: 400, error: "A valid email address is required." };
      const user = await getAuth().getUserByEmail(email);
      return { status: 200, user: { uid: user.uid, email: user.email ?? null } };
    }
    if (typeof body.uid === "string" && body.uid.trim().length > 0 && body.uid.length <= 128) {
      const user = await getAuth().getUser(body.uid.trim());
      return { status: 200, user: { uid: user.uid, email: user.email ?? null } };
    }
    return { status: 400, error: "Provide an email or valid user ID." };
  } catch (error) {
    if (error?.code === "auth/user-not-found") {
      return { status: 200, user: null };
    }
    throw error;
  }
}

async function updateFirebaseAuthUser(body) {
  if (!validAuthUserInput(body)) return { status: 400, error: "A valid user ID is required." };
  const updates = {};
  if (body.email !== undefined) {
    if (typeof body.email !== "string" || !body.email.includes("@")) {
      return { status: 400, error: "A valid email address is required." };
    }
    updates.email = body.email.trim().toLowerCase();
    updates.emailVerified = true;
  }
  if (body.password !== undefined) {
    if (typeof body.password !== "string" || body.password.length < 6 || body.password.length > 128) {
      return { status: 400, error: "Password must be between 6 and 128 characters." };
    }
    updates.password = body.password;
  }
  if (!Object.keys(updates).length) return { status: 400, error: "No account changes were provided." };

  try {
    const user = await getAuth().updateUser(body.uid, updates);
    await syncFirebaseUserClaims(user);
    return { status: 200, uid: user.uid };
  } catch (error) {
    if (error?.code === "auth/email-already-exists") {
      return { status: 409, error: "Another login already uses this email." };
    }
    if (error?.code === "auth/weak-password" || error?.code === "auth/invalid-password") {
      return { status: 400, error: "This password is too common. Please use a stronger one." };
    }
    throw error;
  }
}

async function rollbackFirebaseAuthUser(identity, body) {
  if (!validAuthUserInput(body)) return { status: 400, error: "A valid user ID is required." };
  if (body.uid === identity.userId) return { status: 403, error: "You cannot roll back your own account." };

  for (const [col, field] of [
    ["flats", "resident_user_id"],
    ["user_roles", "user_id"],
    ["society_committee", "user_id"],
    ["change_proposals", "submitted_by"],
    ["change_audit", "actor_id"],
  ]) {
    const snap = await db.collection(col).where(field, "==", body.uid).limit(1).get();
    if (!snap.empty) return { status: 409, error: "This account is already linked to application data." };
  }
  const roleDoc = await db.collection("user_roles").doc(body.uid).get();
  if (roleDoc.exists) return { status: 409, error: "This account is already linked to application data." };

  await getAuth().deleteUser(body.uid);
  return { status: 204 };
}

export const manageFirebaseAuthUser = onRequest(
  { region: "us-central1", maxInstances: 5, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return responseError(res, 405, "POST is required.");
    if (!req.is("application/json")) return responseError(res, 415, "JSON content is required.");

    try {
      const identity = await authenticate(req);
      if (!identity) return responseError(res, 401, "A valid signed-in session is required.");
      const body = req.body;
      const canManage = identity.roles.has("admin") || identity.roles.has("president");
      const canLookup = canManage || identity.roles.has("secretary");
      if (body?.action === "lookup") {
        if (!canLookup) return responseError(res, 403, "You do not have permission to look up accounts.");
        const result = await lookupFirebaseAuthUser(body);
        return res.status(result.status).json(result);
      }
      if (!canManage) {
        return responseError(res, 403, "You do not have permission to manage accounts.");
      }

      if (body?.action === "create") {
        const result = await createFirebaseAuthUser(body);
        return res.status(result.status).json(result);
      }
      if (body?.action === "update") {
        const result = await updateFirebaseAuthUser(body);
        return res.status(result.status).json(result);
      }
      if (body?.action === "rollback") {
        const result = await rollbackFirebaseAuthUser(identity, body);
        return result.status === 204 ? res.status(204).end() : res.status(result.status).json(result);
      }
      return responseError(res, 400, "Unsupported account operation.");
    } catch (error) {
      console.error("Firebase Auth account operation failed.");
      return responseError(res, 502, "The account service is temporarily unavailable.");
    }
  },
);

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
