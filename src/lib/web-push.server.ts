import {
  adminFsCreateDoc,
  adminFsDeleteDoc,
  adminFsGetDoc,
  adminFsListCollection,
  adminFsPatchDoc,
} from "@/integrations/firebase/admin-rest.server";
import { classifyPushResponse, MAX_PUSH_ATTEMPTS, nextAttemptAt } from "./push-rules";
import { b64url, deriveVapidKeys, encryptPayload, sha256Hex, vapidAuthorization, type VapidKeys } from "./web-push-crypto";

export type PushPayload = { title: string; body: string; url?: string; tag?: string };
export type PushEvent = { eventType: string; eventId: string };

const SUBJECT = "mailto:support@sadan.cloud";

let cached: Promise<VapidKeys> | null = null;
function vapidKeys(): Promise<VapidKeys> {
  const seed = process.env["VAPID_SEED"];
  if (!seed) throw new Error("Notification key is not configured");
  cached ??= deriveVapidKeys(seed);
  return cached;
}

export async function vapidPublicKey(): Promise<string> {
  return b64url((await vapidKeys()).publicKey);
}

/** Sends Web Push directly to verified subscriptions using VAPID_SEED (no service-account Firestore access required). */
export async function sendDirectPushToSubscriptions(
  subs: Array<{ endpoint: string; p256dh: string; auth: string }>,
  payload: PushPayload,
  tag?: string,
): Promise<{ accepted: number; failed: number }> {
  if (!subs.length) return { accepted: 0, failed: 0 };
  const keys = await vapidKeys();
  const tagged = { ...payload, ...(tag ? { tag } : {}) };
  let accepted = 0;
  let failed = 0;
  for (const sub of subs) {
    try {
      const encrypted = await encryptPayload(JSON.stringify(tagged), sub.p256dh, sub.auth);
      const res = await fetch(sub.endpoint, {
        method: "POST",
        headers: {
          TTL: "86400",
          Urgency: "high",
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          Authorization: await vapidAuthorization(sub.endpoint, keys, SUBJECT),
        },
        body: encrypted as unknown as BodyInit,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) accepted++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { accepted, failed };
}

/** Sends a direct Web Push test notification to one subscription without requiring service-account Firestore access. */
export async function sendTestPushToSubscription(sub: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<{ accepted: number; status: number; detail?: string }> {
  const keys = await vapidKeys();
  const payload: PushPayload = {
    title: "SadanCloud",
    body: "Notifications are working on this device.",
    url: "/settings",
    tag: "sadancloud-test",
  };
  const body = await encryptPayload(JSON.stringify(payload), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      TTL: "86400",
      Urgency: "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      Authorization: await vapidAuthorization(sub.endpoint, keys, SUBJECT),
    },
    body: body as unknown as BodyInit,
    signal: AbortSignal.timeout(10_000),
  });
  const detail = res.ok ? undefined : (await res.text().catch(() => "")).slice(0, 140) || `HTTP ${res.status}`;
  return { accepted: res.ok ? 1 : 0, status: res.status, ...(detail ? { detail } : {}) };
}

type Sub = { id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(logId: string, sub: Sub, payload: PushPayload, attempts: number) {
  let status = 0;
  let error: string | null = null;
  try {
    const keys = await vapidKeys();
    const body = await encryptPayload(JSON.stringify(payload), sub.p256dh, sub.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        TTL: "86400",
        Urgency: "high",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        Authorization: await vapidAuthorization(sub.endpoint, keys, SUBJECT),
      },
      body: body as unknown as BodyInit,
    });
    status = res.status;
    if (!res.ok) error = `Push service answered ${res.status}: ${(await res.text()).slice(0, 200)}`;
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 200) : "Network error";
  }
  const outcome = status ? classifyPushResponse(status) : "retry";
  const tries = attempts + 1;
  if (outcome === "expired") {
    await adminFsDeleteDoc(`push_subscriptions/${sub.id}`);
  }
  await adminFsPatchDoc(`push_delivery_logs/${logId}`, {
    status: outcome === "accepted" ? "accepted" : outcome === "expired" ? "expired" : "failed",
    attempts: tries,
    http_status: status || null,
    error_message: error,
    accepted_at: outcome === "accepted" ? new Date().toISOString() : null,
    next_attempt_at: outcome === "retry" ? nextAttemptAt(tries) : null,
    updated_at: new Date().toISOString(),
  });
  return outcome;
}

export type StoredPushSubscription = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** Lists all currently enabled device push subscriptions once for batch dispatch. */
export async function listEnabledPushSubscriptions(): Promise<StoredPushSubscription[]> {
  const allSubs = await adminFsListCollection("push_subscriptions");
  return allSubs
    .filter((d) => Boolean(d["enabled"]) && typeof d["endpoint"] === "string" && typeof d["p256dh"] === "string" && typeof d["auth"] === "string")
    .map((d) => ({
      id: String(d["id"] ?? ""),
      user_id: String(d["user_id"] ?? ""),
      endpoint: String(d["endpoint"] ?? ""),
      p256dh: String(d["p256dh"] ?? ""),
      auth: String(d["auth"] ?? ""),
    }));
}

/**
 * Sends one notification to every enabled device of the given users.
 * The (event, device) unique key means repeated calls never notify a device twice.
 * "accepted" means the push service took the message; it does not prove the phone showed it.
 */
export async function sendPushToUsers(
  userIds: string[],
  payload: PushPayload,
  event: PushEvent,
  preloadedSubs?: StoredPushSubscription[],
) {
  const ids = [...new Set(userIds)].filter(Boolean);
  const result = { accepted: 0, failed: 0, expired: 0, skipped: 0 };
  if (!ids.length) return result;
  const idSet = new Set(ids);
  const tagged = { ...payload, tag: payload.tag ?? `${event.eventType}-${event.eventId}` };
  const allSubs = preloadedSubs ?? (await listEnabledPushSubscriptions());
  const subs = allSubs.filter((d) => idSet.has(d.user_id));
  for (const sub of subs) {
    const endpointHash = await sha256Hex(sub.endpoint);
    const logId = `${event.eventType}__${event.eventId}__${sub.id}`;
    const created = await adminFsCreateDoc("push_delivery_logs", logId, {
      event_type: event.eventType,
      event_id: event.eventId,
      recipient_id: sub.user_id,
      subscription_id: sub.id,
      endpoint_hash: endpointHash,
      status: "sending",
      payload: tagged,
      attempts: 0,
      created_at: new Date().toISOString(),
    });
    if (!created) {
      result.skipped++;
      continue;
    }
    const outcome = await deliver(logId, sub, tagged, 0);
    if (outcome === "accepted") result.accepted++;
    else if (outcome === "expired") result.expired++;
    else result.failed++;
  }
  return result;
}

/** Retries temporary failures that are due, at most MAX_PUSH_ATTEMPTS per device. */
export async function retryDuePushes(limit = 50) {
  const nowIso = new Date().toISOString();
  const allLogs = await adminFsListCollection("push_delivery_logs");
  const dueDocs = allLogs
    .filter((d) => {
      const attempts = Number(d["attempts"] ?? 0);
      const nextAttempt = typeof d["next_attempt_at"] === "string" ? d["next_attempt_at"] : null;
      return d["status"] === "failed" && attempts < MAX_PUSH_ATTEMPTS && nextAttempt !== null && nextAttempt <= nowIso;
    })
    .slice(0, limit);
  let retried = 0;
  for (const row of dueDocs) {
    const rowId = String(row["id"] ?? "");
    if (!rowId) continue;
    await adminFsPatchDoc(`push_delivery_logs/${rowId}`, { status: "sending", updated_at: new Date().toISOString() });
    const subId = typeof row["subscription_id"] === "string" ? row["subscription_id"] : null;
    const subData = subId ? await adminFsGetDoc(`push_subscriptions/${subId}`) : null;
    if (!subData || !subData["enabled"]) {
      await adminFsPatchDoc(`push_delivery_logs/${rowId}`, {
        status: "expired",
        next_attempt_at: null,
        error_message: "Device no longer signed up",
      });
      continue;
    }
    await deliver(
      rowId,
      {
        id: String(subData["id"] ?? subId ?? ""),
        endpoint: String(subData["endpoint"] ?? ""),
        p256dh: String(subData["p256dh"] ?? ""),
        auth: String(subData["auth"] ?? ""),
      },
      row["payload"] as PushPayload,
      Number(row["attempts"] ?? 0),
    );
    retried++;
  }
  return { retried };
}
