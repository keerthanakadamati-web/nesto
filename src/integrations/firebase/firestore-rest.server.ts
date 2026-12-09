const PROJECT_ID = process.env["VITE_FIREBASE_PROJECT_ID"] || "nestin-dc3c1";
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function decodeValue(v: FirestoreValue | undefined): unknown {
  if (!v) return null;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in v) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields ?? {})) {
      out[k] = decodeValue(val);
    }
    return out;
  }
  return null;
}

function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(encodeValue) } };
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeDoc(doc: { name?: string; fields?: Record<string, FirestoreValue> }): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: doc.name ? doc.name.split("/").pop() ?? "" : "",
  };
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = decodeValue(v);
  }
  return out;
}

export async function fsGetDoc(token: string, path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${BASE_URL}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore read failed (${res.status})`);
  return decodeDoc((await res.json()) as { name?: string; fields?: Record<string, FirestoreValue> });
}

/** Reads `user_roles/{uid}` during provisioning; skips newly generated UIDs and flags cross-society 403s cleanly. */
export async function fsGetTargetUserRole(
  token: string,
  uid: string,
  createdNewAuth: boolean,
): Promise<{ roleDoc: Record<string, unknown> | null; crossSociety: boolean }> {
  if (createdNewAuth) return { roleDoc: null, crossSociety: false };
  try {
    const roleDoc = await fsGetDoc(token, `user_roles/${uid}`);
    return { roleDoc, crossSociety: false };
  } catch (err) {
    if (err instanceof Error && /\(403\)/.test(err.message)) {
      return { roleDoc: null, crossSociety: true };
    }
    throw err;
  }
}

export async function fsListCollection(token: string, collection: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let pageToken = "";
  do {
    const qs = pageToken ? `pageSize=500&pageToken=${encodeURIComponent(pageToken)}` : "pageSize=500";
    const res = await fetch(`${BASE_URL}/${collection}?${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (res.status === 404) return out;
    if (!res.ok) throw new Error(`Firestore list failed (${res.status})`);
    const data = (await res.json()) as {
      documents?: { name?: string; fields?: Record<string, FirestoreValue> }[];
      nextPageToken?: string;
    };
    for (const d of data.documents ?? []) out.push(decodeDoc(d));
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return out;
}

export async function fsQueryEqual(
  token: string,
  collection: string,
  field: string,
  value: string,
  limit = 500,
): Promise<Record<string, unknown>[]> {
  const res = await fetch(`${BASE_URL}:runQuery`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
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
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Firestore query failed (${res.status})`);
  const rows = (await res.json()) as Array<{ document?: { name?: string; fields?: Record<string, FirestoreValue> } }>;
  const out: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (row.document) out.push(decodeDoc(row.document));
  }
  return out;
}

export async function fsPatchDoc(
  token: string,
  path: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (keys.length === 0) return;
  const params = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
  const encodedFields: Record<string, FirestoreValue> = {};
  for (const k of keys) encodedFields[k] = encodeValue(fields[k]);
  const res = await fetch(`${BASE_URL}/${path}?${params}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: encodedFields }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Firestore write failed (${res.status})`);
}

export async function fsAddDoc(
  token: string,
  collection: string,
  fields: Record<string, unknown>,
): Promise<string> {
  const encodedFields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) encodedFields[k] = encodeValue(v);
  }
  const res = await fetch(`${BASE_URL}/${collection}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: encodedFields }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Firestore create failed (${res.status})`);
  const created = (await res.json()) as { name?: string };
  return created.name?.split("/").pop() ?? "";
}
