import {
  adminFsCreateDoc,
  adminFsPatchDoc,
  adminFsQueryEqual,
  adminFsQuerySince,
} from "@/integrations/firebase/admin-rest.server";
import {
  evaluateSecurityAnomalies,
  type SecurityEventRecord,
} from "@/lib/security-monitor";
import { sendPushToUsers } from "@/lib/web-push.server";

const PRIMARY_SITE_URL = "https://sadan.cloud/auth";

export async function listAdminUserIds(): Promise<string[]> {
  const admins = await adminFsQueryEqual("user_roles", "role", "admin", 25).catch(() => []);
  return admins
    .map((d) => String(d["user_id"] ?? d["id"] ?? ""))
    .filter(Boolean);
}

/** Probes live website availability and records latency/status into `security_health/latest`. */
export async function checkWebsiteHealth(now = new Date()): Promise<{
  ok: boolean;
  status: number;
  latencyMs: number;
  checkedAt: string;
  error: string | null;
}> {
  const started = Date.now();
  const checkedAt = now.toISOString();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(PRIMARY_SITE_URL, {
      method: "GET",
      signal: controller.signal,
      headers: { "user-agent": "SadanCloud-SecurityAgent/1.0" },
    }).finally(() => clearTimeout(timeout));
    const latencyMs = Date.now() - started;
    const ok = res.status >= 200 && res.status < 400;
    const health = {
      ok,
      status: res.status,
      latency_ms: latencyMs,
      checked_at: checkedAt,
      target_url: PRIMARY_SITE_URL,
      error: ok ? null : `HTTP ${res.status}`,
    };
    const created = await adminFsCreateDoc("security_health", "latest", health).catch(() => false);
    if (!created) {
      await adminFsPatchDoc("security_health/latest", health).catch(() => {});
    }
    return { ok, status: res.status, latencyMs, checkedAt, error: health.error };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const msg = err instanceof Error ? err.message : "Request failed";
    const health = {
      ok: false,
      status: 0,
      latency_ms: latencyMs,
      checked_at: checkedAt,
      target_url: PRIMARY_SITE_URL,
      error: msg,
    };
    const created = await adminFsCreateDoc("security_health", "latest", health).catch(() => false);
    if (!created) {
      await adminFsPatchDoc("security_health/latest", health).catch(() => {});
    }
    return { ok: false, status: 0, latencyMs, checkedAt, error: msg };
  }
}

/**
 * 24/7 Automated Security Agent run on Cloudflare Cron (`*\/15 * * * *`):
 * checks website health, evaluates recent auth/admin anomalies, and pushes critical alerts to Super Admin.
 */
export async function runScheduledSecurityMonitor(now = new Date()) {
  if (!(process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] || process.env["GOOGLE_SERVICE_ACCOUNT_JSON"])) {
    return { skipped: "missing Firebase service account credentials" };
  }

  const health = await checkWebsiteHealth(now);
  let cachedAdminIds: string[] | null = null;
  const getAdminIds = async () => {
    cachedAdminIds ??= await listAdminUserIds();
    return cachedAdminIds;
  };

  if (!health.ok) {
    const downKey = `uptime-${now.toISOString().slice(0, 13)}`;
    const inserted = await adminFsCreateDoc("security_alerts", downKey, {
      event_type: "uptime_check_failed",
      severity: "critical",
      society_id: null,
      title: `Website health check failed (${health.error || "unreachable"})`,
      detail: `${PRIMARY_SITE_URL} returned status ${health.status} in ${health.latencyMs}ms.`,
      resolved: false,
      created_at: now.toISOString(),
    }).catch(() => false);
    if (inserted && process.env["VAPID_SEED"]) {
      const adminIds = await getAdminIds();
      if (adminIds.length > 0) {
        await sendPushToUsers(
          adminIds,
          {
            title: "SadanCloud Health Alert",
            body: `Site check failed (${health.error || `HTTP ${health.status}`}).`,
            url: "/security",
            tag: downKey,
          },
          { eventType: "security_alert", eventId: downKey },
        ).catch(() => {});
      }
    }
  }

  const cutoff24h = now.getTime() - 24 * 60 * 60 * 1000;
  const rawEvents = await adminFsQuerySince(
    "security_events",
    "created_at",
    new Date(cutoff24h).toISOString(),
    250,
  ).catch(() => []);
  const events: SecurityEventRecord[] = rawEvents
    .map((d) => ({
      id: String(d["id"] ?? ""),
      event_type: String(d["event_type"] ?? "login_success") as SecurityEventRecord["event_type"],
      severity: (String(d["severity"] ?? "info") as SecurityEventRecord["severity"]),
      society_id: typeof d["society_id"] === "string" ? d["society_id"] : null,
      actor_uid: typeof d["actor_uid"] === "string" ? d["actor_uid"] : null,
      actor_role: typeof d["actor_role"] === "string" ? d["actor_role"] : null,
      target_hint: typeof d["target_hint"] === "string" ? d["target_hint"] : null,
      ip_hash: typeof d["ip_hash"] === "string" ? d["ip_hash"] : null,
      country: typeof d["country"] === "string" ? d["country"] : null,
      user_agent: typeof d["user_agent"] === "string" ? d["user_agent"] : null,
      detail: String(d["detail"] ?? ""),
      created_at: String(d["created_at"] ?? ""),
    }))
    .filter((e) => {
      const ts = Date.parse(e.created_at);
      return Number.isFinite(ts) && ts >= cutoff24h;
    });

  const anomalies = evaluateSecurityAnomalies(events, now.getTime());
  let alertsTriggered = 0;

  for (const anomaly of anomalies) {
    const inserted = await adminFsCreateDoc("security_alerts", anomaly.key, {
      event_type: anomaly.event_type,
      severity: anomaly.severity,
      society_id: anomaly.society_id,
      title: anomaly.title,
      detail: anomaly.detail,
      resolved: false,
      created_at: now.toISOString(),
    }).catch(() => false);

    if (inserted) {
      alertsTriggered += 1;
      if (anomaly.severity === "critical" && process.env["VAPID_SEED"]) {
        const adminIds = await getAdminIds();
        if (adminIds.length > 0) {
          await sendPushToUsers(
            adminIds,
            {
              title: "Security Alert · SadanCloud",
              body: anomaly.title,
              url: "/security",
              tag: anomaly.key,
            },
            { eventType: "security_alert", eventId: anomaly.key },
          ).catch(() => {});
        }
      }
    }
  }

  return {
    healthOk: health.ok,
    healthStatus: health.status,
    latencyMs: health.latencyMs,
    evaluatedEvents: events.length,
    anomaliesDetected: anomalies.length,
    alertsTriggered,
  };
}
