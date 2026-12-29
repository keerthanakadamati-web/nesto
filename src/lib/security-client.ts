import type { SecurityEventType, SecuritySeverity } from "@/lib/security-monitor";
import { recordSecurityEvent } from "@/lib/security.functions";

/** Fire-and-forget security telemetry helper; global middleware attaches auth headers when signed in. */
export async function logSecurityEventClient(input: {
  eventType: Exclude<
    SecurityEventType,
    "uptime_check_failed" | "brute_force_detected" | "suspicious_login_detected"
  >;
  severity?: SecuritySeverity;
  societyId?: string | null;
  targetEmail?: string | null;
  detail: string;
}): Promise<void> {
  try {
    await recordSecurityEvent({ data: input });
  } catch {
    // Telemetry must never break auth or admin actions
  }
}
