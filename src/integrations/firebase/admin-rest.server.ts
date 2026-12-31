import { importPKCS8, SignJWT } from "jose";

const PROJECT_ID = process.env["VITE_FIREBASE_PROJECT_ID"] || "nestin-dc3c1";
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function fromValue(v: FirestoreValue): unknown {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(fromValue);
  if ("mapValue" in v) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields ?? {})) {
      out[k] = fromValue(val);
    }
    return out;
  }
  return null;
}

function toValue(v: unknown): FirestoreValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val !== undefined) fields[k] = toValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function fromDoc(doc: { name: string; fields?: Record<string, FirestoreValue> }): Record<string, unknown> {
  const out: Record<string, unknown> = { id: doc.name.split("/").pop() ?? "" };
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = fromValue(v);
  }
  return out;
}

let cachedToken: { token: string; expiresAt: number } | null = null;
let cachedCloudToken: { token: string; expiresAt: number } | null = null;

async function mintServiceAccountToken(scope: string): Promise<{ token: string; expiresAt: number }> {
  const raw = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] || process.env["GOOGLE_SERVICE_ACCOUNT_JSON"];
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured for server hooks.");
  }
  const sa = JSON.parse(raw) as { client_email: string; private_key: string };
  const key = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({ scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setSubject(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth token exchange failed (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in?: number };
  return { token: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
}

async function getAdminAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.token;
  }
  cachedToken = await mintServiceAccountToken(
    "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit",
  );
  return cachedToken.token;
}

export async function getCloudPlatformAccessToken(): Promise<string> {
  if (cachedCloudToken && Date.now() < cachedCloudToken.expiresAt - 60_000) {
    return cachedCloudToken.token;
  }
  cachedCloudToken = await mintServiceAccountToken("https://www.googleapis.com/auth/cloud-platform");
  return cachedCloudToken.token;
}

export async function adminFsGetDoc(docPath: string): Promise<Record<string, unknown> | null> {
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}/${docPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${docPath} failed (${res.status})`);
  const doc = (await res.json()) as { name: string; fields?: Record<string, FirestoreValue> };
  return fromDoc(doc);
}

export async function adminFsListCollection(collectionPath: string): Promise<Array<Record<string, unknown>>> {
  const token = await getAdminAccessToken();
  const out: Array<Record<string, unknown>> = [];
  let pageToken = "";
  do {
    const url = new URL(`${BASE_URL}/${collectionPath}`);
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Firestore LIST ${collectionPath} failed (${res.status})`);
    const json = (await res.json()) as {
      documents?: Array<{ name: string; fields?: Record<string, FirestoreValue> }>;
      nextPageToken?: string;
    };
    for (const d of json.documents ?? []) out.push(fromDoc(d));
    pageToken = json.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

export async function adminFsCreateDoc(
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<boolean> {
  const token = await getAdminAccessToken();
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toValue(v);
  }
  const url = `${BASE_URL}/${collectionPath}/${encodeURIComponent(docId)}?currentDocument.exists=false`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (res.status === 409 || res.status === 412) return false;
  if (!res.ok) throw new Error(`Firestore CREATE ${collectionPath}/${docId} failed (${res.status})`);
  return true;
}

export async function adminFsPatchDoc(docPath: string, data: Record<string, unknown>): Promise<void> {
  const fields: Record<string, FirestoreValue> = {};
  const mask: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toValue(v);
      mask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
    }
  }
  if (mask.length === 0) return;
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}/${docPath}?${mask.join("&")}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`Firestore PATCH ${docPath} failed (${res.status})`);
}

export async function adminFsQueryEqual(
  collectionPath: string,
  field: string,
  value: string,
  limit = 500,
): Promise<Array<Record<string, unknown>>> {
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionPath }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: "EQUAL",
            value: { stringValue: value },
          },
        },
        limit,
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore QUERY ${collectionPath} failed (${res.status})`);
  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    if (row.document) out.push(fromDoc(row.document));
  }
  return out;
}

export async function adminFsQuerySince(
  collectionPath: string,
  field: string,
  minValue: string,
  limit = 250,
): Promise<Array<Record<string, unknown>>> {
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionPath }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: "GREATER_THAN_OR_EQUAL",
            value: { stringValue: minValue },
          },
        },
        orderBy: [{ field: { fieldPath: field }, direction: "DESCENDING" }],
        limit,
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore QUERY ${collectionPath} failed (${res.status})`);
  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    if (row.document) out.push(fromDoc(row.document));
  }
  return out;
}

export async function adminFsQueryUntil(
  collectionPath: string,
  field: string,
  maxValue: string,
  limit = 100,
): Promise<Array<Record<string, unknown>>> {
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}:runQuery`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionPath }],
        where: {
          fieldFilter: {
            field: { fieldPath: field },
            op: "LESS_THAN_OR_EQUAL",
            value: { stringValue: maxValue },
          },
        },
        orderBy: [{ field: { fieldPath: field }, direction: "ASCENDING" }],
        limit,
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore QUERY ${collectionPath} failed (${res.status})`);
  const rows = (await res.json()) as Array<{ document?: { name: string; fields?: Record<string, FirestoreValue> } }>;
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    if (row.document) out.push(fromDoc(row.document));
  }
  return out;
}

export async function adminStorageDeleteObject(
  objectPath: string,
  bucketName = process.env["VITE_FIREBASE_STORAGE_BUCKET"] || `${PROJECT_ID}.firebasestorage.app`,
): Promise<boolean> {
  const clean = objectPath.replace(/^\/+/, "");
  if (!clean) return false;
  const token = await getCloudPlatformAccessToken();
  const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucketName)}/o/${encodeURIComponent(clean)}`;
  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Storage DELETE ${clean} failed (${res.status})`);
  return true;
}

export async function adminFsDeleteDoc(docPath: string): Promise<void> {
  const token = await getAdminAccessToken();
  const res = await fetch(`${BASE_URL}/${docPath}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) throw new Error(`Firestore DELETE ${docPath} failed (${res.status})`);
}

function mapIdentityToolkitError(rawMessage: string, fallback: string): Error {
  if (/WEAK_PASSWORD|INVALID_PASSWORD|easy to guess|pwned|common/i.test(rawMessage)) {
    return new Error("This password is too common. Please use a stronger password with letters, numbers and a symbol.");
  }
  if (/EMAIL_EXISTS/i.test(rawMessage)) {
    return new Error("Another login already uses this email.");
  }
  if (/INVALID_EMAIL/i.test(rawMessage)) {
    return new Error("Please enter a valid email address.");
  }
  return new Error(rawMessage ? `${fallback} (${rawMessage})` : fallback);
}

export async function adminLookupUserByEmail(
  email: string,
): Promise<{ uid: string; email: string | null } | null> {
  const token = await getAdminAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email: [email] }),
    },
  );
  if (!res.ok) {
    throw new Error(`Firebase user lookup failed (${res.status}).`);
  }
  const json = (await res.json()) as { users?: Array<{ localId?: string; email?: string }> };
  const match = json.users?.[0];
  if (!match?.localId) return null;
  return { uid: match.localId, email: match.email ?? null };
}

export async function adminCreateAuthUser(input: {
  uid: string;
  email: string;
  password: string;
}): Promise<void> {
  const token = await getAdminAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        localId: input.uid,
        email: input.email,
        password: input.password,
        emailVerified: true,
      }),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw mapIdentityToolkitError(body?.error?.message ?? "", "Could not create the Firebase login.");
  }
}

export async function adminUpdateAuthPassword(uid: string, password: string): Promise<void> {
  const token = await getAdminAccessToken();
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ localId: uid, password }),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw mapIdentityToolkitError(body?.error?.message ?? "", "Could not update the tenant password.");
  }
}

export async function adminDeleteAuthUser(uid: string): Promise<void> {
  const token = await getAdminAccessToken();
  await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:delete`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ localId: uid }),
  });
}

export async function adminLookupUserEmail(uid: string): Promise<string | null> {
  try {
    const token = await getAdminAccessToken();
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ localId: [uid] }),
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { users?: Array<{ email?: string }> };
    return json.users?.[0]?.email ?? null;
  } catch {
    return null;
  }
}

export async function adminAuthSetCustomClaims(
  uid: string,
  claims: Record<string, unknown>,
): Promise<boolean> {
  try {
    const token = await getAdminAccessToken();
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          localId: uid,
          customAttributes: JSON.stringify(claims),
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}
