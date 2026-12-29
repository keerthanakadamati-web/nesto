import { describe, expect, it } from "vitest";
import {
  evaluateSecurityAnomalies,
  isLoginLockoutActive,
  maskEmailForLog,
  summarizeUserAgent,
  type SecurityEventRecord,
} from "./security-monitor";

function makeEvent(overrides: Partial<SecurityEventRecord>): SecurityEventRecord {
  return {
    id: crypto.randomUUID(),
    event_type: "login_success",
    severity: "info",
    society_id: "s1",
    actor_uid: "u1",
    actor_role: "resident",
    target_hint: "ra***@gmail.com",
    ip_hash: "hash1234",
    country: "IN",
    user_agent: "Android · Chrome",
    detail: "test",
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("security monitor helpers", () => {
  it("activates temporary lockout after 5 failed logins within window and releases after cooldown", () => {
    const now = Date.UTC(2026, 11, 29, 10, 0, 0);
    const fourFailures = Array.from({ length: 4 }, (_, i) => ({
      created_at: new Date(now - i * 30_000).toISOString(),
    }));
    expect(isLoginLockoutActive(fourFailures, now).locked).toBe(false);

    const fiveFailures = [
      ...fourFailures,
      { created_at: new Date(now - 2 * 60_000).toISOString() },
    ];
    const locked = isLoginLockoutActive(fiveFailures, now);
    expect(locked.locked).toBe(true);
    expect(locked.retryAfterSec).toBe(300);

    const afterCooldown = isLoginLockoutActive(fiveFailures, now + 6 * 60_000);
    expect(afterCooldown.locked).toBe(false);
  });

  it("detects brute-force bursts, repeated wrong-society probes, country anomalies, and mass deletions", () => {
    const now = Date.UTC(2026, 11, 29, 10, 30, 0);
    const events: SecurityEventRecord[] = [
      // Historical IN login for president
      makeEvent({
        event_type: "login_success",
        actor_uid: "pres-1",
        actor_role: "president",
        country: "IN",
        created_at: new Date(now - 2 * 3600_000).toISOString(),
      }),
      // Sudden RU login for president
      makeEvent({
        event_type: "login_success",
        actor_uid: "pres-1",
        actor_role: "president",
        country: "RU",
        created_at: new Date(now - 60_000).toISOString(),
      }),
      // 5 failed logins
      ...Array.from({ length: 5 }, (_, i) =>
        makeEvent({
          event_type: "login_failed",
          target_hint: "vi***@sadan.cloud",
          created_at: new Date(now - i * 10_000).toISOString(),
        }),
      ),
      // 3 wrong society attempts
      ...Array.from({ length: 3 }, (_, i) =>
        makeEvent({
          event_type: "wrong_society_login",
          ip_hash: "badip999",
          created_at: new Date(now - i * 20_000).toISOString(),
        }),
      ),
      // 3 flat deletions
      ...Array.from({ length: 3 }, (_, i) =>
        makeEvent({
          event_type: "flat_deleted",
          created_at: new Date(now - i * 15_000).toISOString(),
        }),
      ),
    ];

    const anomalies = evaluateSecurityAnomalies(events, now);
    expect(anomalies.some((a) => a.event_type === "brute_force_detected")).toBe(true);
    expect(anomalies.some((a) => a.title.includes("Unusual committee login country"))).toBe(true);
    expect(anomalies.some((a) => a.title.includes("Repeated cross-society login probes"))).toBe(true);
    expect(anomalies.some((a) => a.title.includes("Multiple flats deleted"))).toBe(true);
  });

  it("masks emails and summarizes User-Agent cleanly", () => {
    expect(maskEmailForLog("Ramesh@Gmail.com")).toBe("ra***@gmail.com");
    expect(maskEmailForLog("invalid")).toBeNull();
    expect(summarizeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1")).toBe("iOS · Safari");
    expect(summarizeUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/128.0.0.0")).toBe("Android · Chrome");
  });
});
