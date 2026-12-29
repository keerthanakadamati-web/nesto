import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import {
  adminFsCreateDoc,
  adminFsGetDoc,
  adminFsPatchDoc,
  adminFsQuerySince,
} from "@/integrations/firebase/admin-rest.server";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import {
  isLoginLockoutActive,
  maskEmailForLog,
  summarizeUserAgent,
  type SecurityEventRecord,
  type SecurityEventType,
  type SecuritySeverity,
} from "@/lib/security-monitor";
import { runScheduledSecurityMonitor } from "@/lib/scheduled-security.server";
import { extractRole } from "@/lib/society-scope";

const FIREBASE_PROJECT_ID =
  import.meta.env["VITE_FIREBASE_PROJECT_ID"] || process.env["VITE_FIREBASE_PROJECT_ID"] || "nestin-dc3c1";
const FIREBASE_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

async function sha256ShortHex(input: string): Promise<string> {
  const salt = process.env["VAPID_SEED"] || FIREBASE_PROJECT_ID;
  const bytes = new TextEncoder().encode(`${salt}:${input}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readClientContext() {
  const req = getRequest();
  const rawIp =
    req?.headers?.get("cf-connecting-ip") ||
    req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null;
  const ipHash = rawIp ? await sha256ShortHex(rawIp) : null;
  const country = req?.headers?.get("cf-ipcountry") || null;
  const userAgent = summarizeUserAgent(req?.headers?.get("user-agent"));
  return { req, ipHash, country, userAgent };
}

async function verifyOptionalBearer(req: Request | undefined): Promise<{ uid: string; role: string | null } | null> {
  const authHeader = req?.headers?.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader);
  if (!match?.[1]) return null;
  try {
    const { payload } = await jwtVerify(match[1], FIREBASE_JWKS, {
      audience: FIREBASE_PROJECT_ID,
      issuer: FIREBASE_ISSUER,
    });
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    const roleDoc = await adminFsGetDoc(`user_roles/${payload.sub}`).catch(() => null);
    return { uid: payload.sub, role: extractRole(roleDoc) || null };
  } catch {
    return null;
  }
}

const ALLOWED_UNAUTH_EVENTS = new Set<SecurityEventType>([
  "login_failed",
  "wrong_society_login",
  "password_reset_requested",
]);

/** Records an auth or high-risk audit event into `security_events` cleanly from the server. */
export const recordSecurityEvent = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      eventType: z.enum([
        "login_success",
        "login_failed",
        "wrong_society_login",
        "password_reset_requested",
        "role_changed",
        "login_created",
        "aadhaar_revealed",
        "flat_deleted",
        "register_exported",
      ]),
      severity: z.enum(["info", "warn", "critical"]).optional(),
      societyId: z.string().trim().nullable().optional(),
      targetEmail: z.string().trim().nullable().optional(),
      detail: z.string().trim().max(300),
    }),
  )
  .handler(async ({ data }) => {
    try {
      const { req, ipHash, country, userAgent } = await readClientContext();
      const caller = await verifyOptionalBearer(req);
      if (!caller && !ALLOWED_UNAUTH_EVENTS.has(data.eventType)) {
        return { recorded: false };
      }

      const defaultSeverity: SecuritySeverity =
        data.eventType === "wrong_society_login" ||
        data.eventType === "aadhaar_revealed" ||
        data.eventType === "flat_deleted" ||
        data.eventType === "role_changed"
          ? "warn"
          : "info";

      const id = crypto.randomUUID();
      await adminFsCreateDoc("security_events", id, {
        event_type: data.eventType,
        severity: data.severity ?? defaultSeverity,
        society_id: data.societyId?.trim() || null,
        actor_uid: caller?.uid ?? null,
        actor_role: caller?.role ?? null,
        target_hint: maskEmailForLog(data.targetEmail),
        ip_hash: ipHash,
        country,
        user_agent: userAgent,
        detail: data.detail.slice(0, 300),
        created_at: new Date().toISOString(),
      }).catch(() => {});

      return { recorded: true };
    } catch {
      return { recorded: false };
    }
  });

/** Checks recent failed logins for this IP or target email before allowing a sign-in attempt. */
export const checkLoginRateLimit = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      email: z.string().trim().optional(),
    }),
  )
  .handler(async ({ data }) => {
    try {
      const { ipHash } = await readClientContext();
      const targetHint = maskEmailForLog(data.email);
      const since15m = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const events = await adminFsQuerySince("security_events", "created_at", since15m, 100).catch(() => []);
      const failed = events.filter((e) => {
        if (e["event_type"] !== "login_failed") return false;
        const sameTarget = targetHint && e["target_hint"] === targetHint;
        const sameIp = ipHash && e["ip_hash"] === ipHash;
        return Boolean(sameTarget || sameIp);
      });
      const records = failed.map((e) => ({ created_at: String(e["created_at"] ?? "") }));
      return isLoginLockoutActive(records);
    } catch {
      return { locked: false, retryAfterSec: 0, failureCount: 0 };
    }
  });

/** Super Admin-only endpoint returning live website health, alerts, and recent security events. */
export const getSecurityDashboardData = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    if (extractRole(roleDoc) !== "admin") {
      throw new Error("Admin access required.");
    }

    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const since90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const [health, rawAlerts, rawEvents] = await Promise.all([
      adminFsGetDoc("security_health/latest").catch(() => null),
      adminFsQuerySince("security_alerts", "created_at", since90d, 50).catch(() => []),
      adminFsQuerySince("security_events", "created_at", since30d, 150).catch(() => []),
    ]);

    const alerts = rawAlerts
      .map((a) => ({
        id: String(a["id"] ?? ""),
        event_type: String(a["event_type"] ?? ""),
        severity: String(a["severity"] ?? "warn"),
        society_id: typeof a["society_id"] === "string" ? a["society_id"] : null,
        title: String(a["title"] ?? "Security Alert"),
        detail: String(a["detail"] ?? ""),
        resolved: Boolean(a["resolved"]),
        created_at: String(a["created_at"] ?? ""),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 40);

    const events: SecurityEventRecord[] = rawEvents
      .map((d) => ({
        id: String(d["id"] ?? ""),
        event_type: String(d["event_type"] ?? "login_success") as SecurityEventType,
        severity: (String(d["severity"] ?? "info") as SecuritySeverity),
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
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 100);

    return {
      health: health
        ? {
            ok: Boolean(health["ok"]),
            status: Number(health["status"] ?? 0),
            latency_ms: Number(health["latency_ms"] ?? 0),
            checked_at: String(health["checked_at"] ?? ""),
            target_url: String(health["target_url"] ?? ""),
            error: typeof health["error"] === "string" ? health["error"] : null,
          }
        : null,
      alerts,
      events,
    };
  });

export const triggerSecurityScanNow = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    if (extractRole(roleDoc) !== "admin") {
      throw new Error("Admin access required.");
    }
    return runScheduledSecurityMonitor();
  });

export const resolveSecurityAlert = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator(z.object({ alertId: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const roleDoc = await adminFsGetDoc(`user_roles/${context.userId}`).catch(() => null);
    if (extractRole(roleDoc) !== "admin") {
      throw new Error("Admin access required.");
    }
    await adminFsPatchDoc(`security_alerts/${data.alertId}`, {
      resolved: true,
      resolved_at: new Date().toISOString(),
    });
    return { ok: true };
  });
