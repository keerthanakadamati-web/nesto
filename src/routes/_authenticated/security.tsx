import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Notice, PageHero, Panel, QuietButton } from "@/components/app-ui";
import { PageLoader } from "@/components/page-loader";
import { Button } from "@/components/ui/button";
import { migrateSocietyAadhaarEncryption } from "@/lib/crypto.functions";
import { useSessionRole } from "@/lib/session";
import type { SecurityEventRecord } from "@/lib/security-monitor";
import {
  getSecurityDashboardData,
  resolveSecurityAlert,
  triggerSecurityScanNow,
} from "@/lib/security.functions";

export const Route = createFileRoute("/_authenticated/security")({
  head: () => ({
    meta: [
      { title: "Security Monitor · SadanCloud" },
      { name: "description", content: "24/7 website health, society login anomalies, and PII encryption." },
      { property: "og:title", content: "Security Monitor · SadanCloud" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: SecurityMonitorPage,
});

type DashboardState = {
  health: {
    ok: boolean;
    status: number;
    latency_ms: number;
    checked_at: string;
    target_url: string;
    error: string | null;
  } | null;
  alerts: Array<{
    id: string;
    event_type: string;
    severity: string;
    society_id: string | null;
    title: string;
    detail: string;
    resolved: boolean;
    created_at: string;
  }>;
  events: SecurityEventRecord[];
};

function fmtIst(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SecurityMonitorPage() {
  const { role, loading } = useSessionRole();
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardState | null>(null);
  const [filter, setFilter] = useState<"all" | "alerts" | "auth">("all");
  const [busy, setBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await getSecurityDashboardData();
      setData(res);
    } catch (err) {
      setMsg({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not load security monitor.",
      });
    }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (role !== "admin") {
      void navigate({ to: "/dashboard", replace: true });
      return;
    }
    void load();
  }, [loading, role, load, navigate]);

  async function runScan() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await triggerSecurityScanNow();
      await load();
      if ("skipped" in res && res.skipped) {
        setMsg({ tone: "error", text: `Scan skipped: ${res.skipped}` });
      } else {
        setMsg({
          tone: "ok",
          text: `24/7 scan complete · Site ${res.healthOk ? "UP" : "ISSUE"} (${res.latencyMs}ms) · ${res.anomaliesDetected} anomalies detected.`,
        });
      }
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof Error ? err.message : "Scan failed." });
    } finally {
      setBusy(false);
    }
  }

  async function runEncryptionMigration() {
    setMigrating(true);
    setMsg(null);
    try {
      const res = await migrateSocietyAadhaarEncryption({ data: {} });
      setMsg({
        tone: "ok",
        text: `AES-256-GCM encryption applied to ${res.migratedFlats} flats and ${res.migratedRegistrations} pending registrations.`,
      });
    } catch (err) {
      setMsg({
        tone: "error",
        text: err instanceof Error ? err.message : "Encryption migration failed.",
      });
    } finally {
      setMigrating(false);
    }
  }

  async function markResolved(alertId: string) {
    try {
      await resolveSecurityAlert({ data: { alertId } });
      await load();
    } catch {
      // ignore
    }
  }

  if (loading || role !== "admin") {
    return <PageLoader title="Loading security monitor…" />;
  }

  const openAlerts = (data?.alerts ?? []).filter((a) => !a.resolved);
  const shownEvents = (data?.events ?? []).filter((ev) => {
    if (filter === "alerts") return ev.severity === "warn" || ev.severity === "critical";
    if (filter === "auth") {
      return (
        ev.event_type === "login_success" ||
        ev.event_type === "login_failed" ||
        ev.event_type === "wrong_society_login" ||
        ev.event_type === "password_reset_requested"
      );
    }
    return true;
  });

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <PageHero
          eyebrow="PLATFORM SECURITY AGENT"
          title="24/7 Security & Encryption"
          subtitle="Automated cron checks every 15 minutes across website uptime, society logins, and AES-256-GCM PII protection."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => void runScan()}
                className="rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
              >
                <RefreshCw className={`size-3.5 ${busy ? "animate-spin" : ""}`} />
                {busy ? "Scanning…" : "Run 24/7 check now"}
              </Button>
            </div>
          }
        />

        {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

        <div className="grid gap-4 md:grid-cols-3">
          <Panel className="border-t-4 border-t-emerald-500">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Website Health</span>
              <Activity className="size-4 text-emerald-600" />
            </div>
            <p className="mt-2 flex items-center gap-2 text-xl font-extrabold text-[#13234a]">
              {data?.health ? (
                data.health.ok ? (
                  <>
                    <CheckCircle2 className="size-5 text-emerald-600" />
                    Online ({data.health.status})
                  </>
                ) : (
                  <>
                    <AlertTriangle className="size-5 text-rose-600" />
                    Alert ({data.health.error || data.health.status})
                  </>
                )
              ) : (
                "Pending first cron"
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {data?.health
                ? `${data.health.latency_ms}ms · Checked ${fmtIst(data.health.checked_at)} IST`
                : "Runs automatically every 15 minutes via Cloudflare Cron."}
            </p>
          </Panel>

          <Panel className={`border-t-4 ${openAlerts.length > 0 ? "border-t-rose-500" : "border-t-sky-500"}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Active Alerts</span>
              <ShieldAlert className={`size-4 ${openAlerts.length > 0 ? "text-rose-600" : "text-sky-600"}`} />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-[#13234a]">{openAlerts.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Brute-force bursts, country shifts, mass deletions &amp; uptime alerts
            </p>
          </Panel>

          <Panel className="border-t-4 border-t-indigo-500">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Field Encryption</span>
              <Lock className="size-4 text-indigo-600" />
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-lg font-extrabold text-[#13234a]">
              <ShieldCheck className="size-5 text-indigo-600" />
              AES-256-GCM Active
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={migrating} onClick={() => void runEncryptionMigration()}>
                <KeyRound className="size-3.5" />
                {migrating ? "Encrypting…" : "Encrypt legacy Aadhaar"}
              </Button>
            </div>
          </Panel>
        </div>

        {openAlerts.length > 0 ? (
          <Panel>
            <h2 className="text-lg font-bold text-[#13234a]">Active Security Alerts</h2>
            <ul className="mt-3 divide-y divide-slate-100">
              {openAlerts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-rose-700">{a.title}</p>
                    <p className="text-xs text-slate-600">{a.detail} · {fmtIst(a.created_at)} IST</p>
                  </div>
                  <QuietButton onClick={() => void markResolved(a.id)}>Mark resolved</QuietButton>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#13234a]">Live Security &amp; Login Events</h2>
              <p className="text-xs text-muted-foreground">
                Append-only server telemetry with privacy-safe IP hashes and Cloudflare country codes.
              </p>
            </div>
            <div className="flex gap-1.5">
              {(
                [
                  ["all", "All"],
                  ["alerts", "Warnings"],
                  ["auth", "Logins"],
                ] as const
              ).map(([k, label]) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={filter === k ? "default" : "outline"}
                  onClick={() => setFilter(k)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="p-2.5">Time (IST)</th>
                  <th className="p-2.5">Event</th>
                  <th className="p-2.5">Society</th>
                  <th className="p-2.5">Account / Device</th>
                  <th className="p-2.5">Details</th>
                </tr>
              </thead>
              <tbody>
                {shownEvents.map((ev) => (
                  <tr key={ev.id} className="border-b border-slate-100">
                    <td className="p-2.5 whitespace-nowrap text-slate-600">{fmtIst(ev.created_at)}</td>
                    <td className="p-2.5 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          ev.severity === "critical"
                            ? "bg-rose-100 text-rose-800"
                            : ev.severity === "warn"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {ev.event_type}
                      </span>
                    </td>
                    <td className="p-2.5 whitespace-nowrap font-mono text-xs">{ev.society_id ?? "—"}</td>
                    <td className="p-2.5 text-xs text-slate-700">
                      {[ev.target_hint, ev.actor_role, ev.country, ev.user_agent].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="p-2.5 text-slate-700">{ev.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shownEvents.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No security events recorded yet.</p>
            ) : null}
          </div>
        </Panel>
      </div>
    </main>
  );
}
