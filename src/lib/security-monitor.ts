export type SecuritySeverity = "info" | "warn" | "critical";

export type SecurityEventType =
  | "login_success"
  | "login_failed"
  | "wrong_society_login"
  | "password_reset_requested"
  | "role_changed"
  | "login_created"
  | "aadhaar_revealed"
  | "flat_deleted"
  | "register_exported"
  | "uptime_check_failed"
  | "brute_force_detected"
  | "suspicious_login_detected";

export type SecurityEventRecord = {
  id: string;
  event_type: SecurityEventType;
  severity: SecuritySeverity;
  society_id: string | null;
  actor_uid: string | null;
  actor_role: string | null;
  target_hint: string | null;
  ip_hash: string | null;
  country: string | null;
  user_agent: string | null;
  detail: string;
  created_at: string;
};

export type DetectedAnomaly = {
  key: string;
  event_type: "brute_force_detected" | "suspicious_login_detected";
  severity: "warn" | "critical";
  society_id: string | null;
  title: string;
  detail: string;
};

export const BRUTE_FORCE_THRESHOLD = 5;
export const BRUTE_FORCE_WINDOW_MS = 10 * 60 * 1000;
export const LOGIN_COOLDOWN_MS = 5 * 60 * 1000;

/** Evaluates whether temporary login throttling should activate for an email or IP hash. */
export function isLoginLockoutActive(
  failedEvents: readonly Pick<SecurityEventRecord, "created_at">[],
  nowMs: number = Date.now(),
): { locked: boolean; retryAfterSec: number; failureCount: number } {
  const cutoff = nowMs - BRUTE_FORCE_WINDOW_MS;
  const recent = failedEvents
    .map((e) => Date.parse(e.created_at))
    .filter((ts) => Number.isFinite(ts) && ts >= cutoff)
    .sort((a, b) => b - a);

  if (recent.length < BRUTE_FORCE_THRESHOLD) {
    return { locked: false, retryAfterSec: 0, failureCount: recent.length };
  }

  const latest = recent[0]!;
  const unlockAt = latest + LOGIN_COOLDOWN_MS;
  if (nowMs >= unlockAt) {
    return { locked: false, retryAfterSec: 0, failureCount: recent.length };
  }
  return {
    locked: true,
    retryAfterSec: Math.max(1, Math.ceil((unlockAt - nowMs) / 1000)),
    failureCount: recent.length,
  };
}

/** Scans recent security events to surface brute-force, cross-society probes, country shifts, and bulk sensitive actions. */
export function evaluateSecurityAnomalies(
  events: readonly SecurityEventRecord[],
  nowMs: number = Date.now(),
): DetectedAnomaly[] {
  const anomalies: DetectedAnomaly[] = [];
  const window15m = nowMs - 15 * 60 * 1000;
  const window30m = nowMs - 30 * 60 * 1000;

  const recent15 = events.filter((e) => {
    const ts = Date.parse(e.created_at);
    return Number.isFinite(ts) && ts >= window15m;
  });
  const recent30 = events.filter((e) => {
    const ts = Date.parse(e.created_at);
    return Number.isFinite(ts) && ts >= window30m;
  });

  // 1. Brute-force bursts grouped by IP hash or target email hint
  const failedByKey = new Map<string, SecurityEventRecord[]>();
  for (const ev of recent15) {
    if (ev.event_type !== "login_failed") continue;
    const key = ev.target_hint ? `target:${ev.target_hint}` : ev.ip_hash ? `ip:${ev.ip_hash}` : "";
    if (!key) continue;
    const list = failedByKey.get(key) ?? [];
    list.push(ev);
    failedByKey.set(key, list);
  }
  for (const [key, list] of failedByKey.entries()) {
    if (list.length >= BRUTE_FORCE_THRESHOLD) {
      const sample = list[0]!;
      anomalies.push({
        key: `bf-${key}-${Math.floor(nowMs / (15 * 60 * 1000))}`,
        event_type: "brute_force_detected",
        severity: "critical",
        society_id: sample.society_id,
        title: `Brute-force login burst (${list.length} attempts)`,
        detail: `${list.length} failed sign-in attempts detected for ${sample.target_hint ?? "an IP"} in the last 15 minutes.`,
      });
    }
  }

  // 2. Repeated cross-society intrusion probes
  const wrongSocByIp = new Map<string, SecurityEventRecord[]>();
  for (const ev of recent30) {
    if (ev.event_type !== "wrong_society_login" || !ev.ip_hash) continue;
    const list = wrongSocByIp.get(ev.ip_hash) ?? [];
    list.push(ev);
    wrongSocByIp.set(ev.ip_hash, list);
  }
  for (const [ipHash, list] of wrongSocByIp.entries()) {
    if (list.length >= 3) {
      anomalies.push({
        key: `ws-${ipHash}-${Math.floor(nowMs / (30 * 60 * 1000))}`,
        event_type: "suspicious_login_detected",
        severity: "warn",
        society_id: list[0]?.society_id ?? null,
        title: `Repeated cross-society login probes (${list.length}x)`,
        detail: `Client ${ipHash.slice(0, 8)} attempted ${list.length} blocked cross-society logins in 30 minutes.`,
      });
    }
  }

  // 3. Committee login from new country compared to historical logins
  const committeeRoles = new Set(["admin", "president", "secretary", "treasurer"]);
  const priorCountriesByUid = new Map<string, Set<string>>();
  for (const ev of events) {
    if (ev.event_type !== "login_success" || !ev.actor_uid || !ev.country) continue;
    const ts = Date.parse(ev.created_at);
    if (!Number.isFinite(ts) || ts >= window15m) continue;
    const set = priorCountriesByUid.get(ev.actor_uid) ?? new Set<string>();
    set.add(ev.country);
    priorCountriesByUid.set(ev.actor_uid, set);
  }
  for (const ev of recent15) {
    if (ev.event_type !== "login_success" || !ev.actor_uid || !ev.country) continue;
    if (!ev.actor_role || !committeeRoles.has(ev.actor_role)) continue;
    const known = priorCountriesByUid.get(ev.actor_uid);
    if (known && known.size > 0 && !known.has(ev.country)) {
      anomalies.push({
        key: `geo-${ev.actor_uid}-${ev.country}-${Math.floor(nowMs / (60 * 60 * 1000))}`,
        event_type: "suspicious_login_detected",
        severity: "critical",
        society_id: ev.society_id,
        title: `Unusual committee login country (${ev.country})`,
        detail: `${ev.actor_role} (${ev.target_hint ?? ev.actor_uid}) signed in from ${ev.country}; previous logins were from ${[...known].join(", ")}.`,
      });
    }
  }

  // 4. Bulk flat deletions or sensitive Aadhaar reveals in 15 min
  const deletions = recent15.filter((e) => e.event_type === "flat_deleted");
  if (deletions.length >= 3) {
    anomalies.push({
      key: `del-${deletions[0]?.society_id ?? "all"}-${Math.floor(nowMs / (15 * 60 * 1000))}`,
      event_type: "suspicious_login_detected",
      severity: "critical",
      society_id: deletions[0]?.society_id ?? null,
      title: `Multiple flats deleted (${deletions.length})`,
      detail: `${deletions.length} flats deleted within 15 minutes.`,
    });
  }

  return anomalies;
}

/** Masks an email cleanly for audit logs (e.g., `ra***@gmail.com`). */
export function maskEmailForLog(email: string | null | undefined): string | null {
  const trimmed = (email ?? "").trim().toLowerCase();
  const at = trimmed.indexOf("@");
  if (at <= 0) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

/** Summarizes User-Agent concisely into device family + browser for logs. */
export function summarizeUserAgent(ua: string | null | undefined): string | null {
  const s = (ua ?? "").trim();
  if (!s) return null;
  const os = /iPhone|iPad/i.test(s)
    ? "iOS"
    : /Android/i.test(s)
      ? "Android"
      : /Windows/i.test(s)
        ? "Windows"
        : /Mac OS/i.test(s)
          ? "macOS"
          : "Other OS";
  const browser = /Edg\//i.test(s)
    ? "Edge"
    : /Chrome\//i.test(s)
      ? "Chrome"
      : /Safari\//i.test(s)
        ? "Safari"
        : /Firefox\//i.test(s)
          ? "Firefox"
          : "Browser";
  return `${os} · ${browser}`;
}
