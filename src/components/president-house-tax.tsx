import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { BellRing, Building2, CheckCircle2, ChevronDown, ChevronUp, Download, MessageCircle } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Notice, PageHero, Panel } from "@/components/app-ui";
import { HouseTaxCard } from "@/components/house-tax-card";
import { PageLoader } from "@/components/page-loader";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";
import { rupees, shortDate } from "@/lib/format";
import {
  houseTaxStatusCsv,
  summarizeSocietyHouseTax,
  whatsappHouseTaxReminderUrl,
  type SocietyHouseTaxFlat,
  type SocietyHouseTaxRow,
} from "@/lib/house-tax";
import { isCommittee } from "@/lib/permissions";
import { usePortalMode } from "@/lib/portal-mode";
import { downloadReport } from "@/lib/report-downloads";
import { sendHouseTaxReminderMessage } from "@/lib/resident-messages";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { loadSocietyDocs } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

export function PresidentHouseTax({
  flats,
  societyId,
  societyName,
  standalone = false,
}: {
  flats: SocietyHouseTaxFlat[];
  societyId: string | null;
  societyName: string | null;
  standalone?: boolean;
}) {
  const { role, name } = useSessionRole();
  const visible = isCommittee(role);
  const canRemind = role === "president" || role === "secretary" || role === "admin";
  const [expanded, setExpanded] = useState(true);
  const showRows = standalone || expanded;
  const [filter, setFilter] = useState<"all" | "unpaid" | "paid">("all");
  const [notifyingId, setNotifyingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const today = societyDate();
  const summary = useMemo(() => summarizeSocietyHouseTax(flats, today), [flats, today]);
  const shownRows = useMemo(
    () =>
      summary.rows.filter((r) => {
        if (filter === "paid") return r.status.state === "paid";
        if (filter === "unpaid") return r.status.state !== "paid";
        return true;
      }),
    [summary.rows, filter],
  );

  if (!visible || !flats.length) return null;

  async function notifyOwner(row: SocietyHouseTaxRow) {
    if (!row.residentUserId) return;
    setNotifyingId(row.flatId);
    setFeedback(null);
    try {
      await sendHouseTaxReminderMessage({
        societyId,
        flatId: row.flatId,
        flatNumber: row.flatNumber,
        recipientUserId: row.residentUserId,
        periodLabel: row.status.periodLabel,
        dueDate: row.status.dueDate,
        taxNumber: row.status.taxNumber,
        senderName: name,
        senderRole: role,
      });
      setSentIds((prev) => ({ ...prev, [row.flatId]: true }));
      setFeedback({ tone: "ok", text: `House tax reminder sent to Flat ${row.flatNumber} (${row.residentName}).` });
    } catch {
      setFeedback({ tone: "error", text: `Could not send reminder to Flat ${row.flatNumber}.` });
    } finally {
      setNotifyingId(null);
    }
  }

  return (
    <Panel className="mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            President tracking
          </p>
          <h2 className="mt-1 flex items-center gap-2 font-display text-xl font-semibold tracking-tight">
            <Building2 className="size-5 text-primary" aria-hidden="true" />
            House Tax Status
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Track which flat owners have marked municipal house tax paid vs not paid yet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadReport(
                new Blob([houseTaxStatusCsv(summary.rows, societyName)], { type: "text/csv;charset=utf-8" }),
                `House-Tax-Status-${today}.csv`,
              )
            }
          >
            <Download className="size-3.5" />
            Export CSV
          </Button>
          {!standalone ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setExpanded((v) => !v)}>
              {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {expanded ? "Hide list" : "Show list"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded-full bg-sage px-3 py-1 text-sage-deep">
            Paid: {summary.counts.paid} / {summary.counts.total}
          </span>
          <span className={`rounded-full px-3 py-1 ${summary.counts.unpaid > 0 ? "bg-clay/25 text-clay-deep" : "bg-muted text-muted-foreground"}`}>
            Not paid yet: {summary.counts.unpaid}
          </span>
          {summary.counts.overdue > 0 ? (
            <span className="rounded-full bg-destructive/15 text-destructive px-3 py-1">
              Overdue: {summary.counts.overdue}
            </span>
          ) : null}
        </div>

        {showRows ? (
          <div className="flex flex-wrap gap-1 rounded-full bg-muted p-1" role="group" aria-label="Filter house tax status">
            {(
              [
                ["all", `All (${summary.counts.total})`],
                ["unpaid", `Not Paid (${summary.counts.unpaid})`],
                ["paid", `Paid (${summary.counts.paid})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={filter === key ? "default" : "ghost"}
                className="h-7 rounded-full px-3 text-xs"
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {feedback ? (
        <div className="mt-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      ) : null}

      {showRows ? (
        !shownRows.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {filter === "paid" ? "No flats have marked house tax paid for this cycle yet." : "All flats have marked house tax paid!"}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border-t border-border">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-3 pr-3">Flat / Owner</th>
                  <th className="p-3">PTIN / Assessment</th>
                  <th className="p-3">Cycle &amp; Due</th>
                  <th className="p-3">Status</th>
                  <th className="py-3 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shownRows.map((r) => {
                  const st = r.status;
                  const wa =
                    st.state !== "paid"
                      ? whatsappHouseTaxReminderUrl({
                          phone: r.mobile,
                          flatNumber: r.flatNumber,
                          residentName: r.residentName,
                          periodLabel: st.periodLabel,
                          taxNumber: st.taxNumber,
                          dueDate: st.dueDate,
                          societyName,
                        })
                      : null;
                  const statusClass =
                    st.state === "paid"
                      ? "bg-sage text-sage-deep"
                      : st.state === "overdue"
                        ? "bg-destructive/15 text-destructive"
                        : st.state === "due-soon"
                          ? "bg-clay/25 text-clay-deep"
                          : "bg-muted text-muted-foreground";
                  const statusLabel =
                    st.state === "paid"
                      ? `Paid · ${shortDate(st.paidRecord?.paid_on)}`
                      : st.state === "overdue"
                        ? `Overdue (${Math.abs(st.daysLeft)}d)`
                        : st.daysLeft === 0
                          ? "Due today"
                          : st.state === "due-soon"
                            ? `Due in ${st.daysLeft}d`
                            : "Not paid";

                  return (
                    <tr key={r.flatId}>
                      <td className="py-3 pr-3">
                        <p className="font-semibold">Flat {r.flatNumber}</p>
                        <p className="text-xs text-muted-foreground">{r.residentName}</p>
                      </td>
                      <td className="p-3 font-mono text-xs">{st.taxNumber || "Not set"}</td>
                      <td className="p-3 text-xs">
                        <p className="font-medium">{st.periodLabel}</p>
                        <p className="text-muted-foreground">Due {shortDate(st.dueDate)}</p>
                      </td>
                      <td className="p-3">
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}>
                          {statusLabel}
                        </span>
                        {st.paidRecord ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {st.paidRecord.amount ? rupees(st.paidRecord.amount) : ""}
                            {st.paidRecord.amount && st.paidRecord.reference ? " · " : ""}
                            {st.paidRecord.reference ?? ""}
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        {st.state === "paid" ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-sage-deep">
                            <CheckCircle2 className="size-3.5" />
                            Done
                          </span>
                        ) : canRemind ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {r.residentUserId ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={notifyingId === r.flatId}
                                onClick={() => void notifyOwner(r)}
                              >
                                <BellRing className="size-3.5" />
                                {notifyingId === r.flatId ? "Sending…" : sentIds[r.flatId] ? "Sent" : "Remind"}
                              </Button>
                            ) : null}
                            {wa ? (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
                              >
                                <MessageCircle className="size-3.5" />
                                WhatsApp
                              </a>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </Panel>
  );
}

/** Standalone page for committee Presidents/Secretaries to track municipal house tax status across flats. */
export function HouseTaxTrackerPage() {
  const { role, loading, userId, societyId, societyName } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const navigate = useNavigate();
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";
  const isOwnerResident = role === "resident" && !isTenantView;
  const allowed = isCommittee(role) || isOwnerResident;
  const [flats, setFlats] = useState<SocietyHouseTaxFlat[]>([]);
  const [resolvedSocietyId, setResolvedSocietyId] = useState<string | null>(societyId ?? null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const targetSocietyId = societyId ?? (userId ? (await fetchUserRole(userId)).societyId : null);
      setResolvedSocietyId(targetSocietyId);
      if (!targetSocietyId) {
        setFlats([]);
        return;
      }
      const flatDocs = await loadSocietyDocs("flats", targetSocietyId);
      const list = flatDocs
        .filter((d) => belongsToSociety(d.data()["society_id"], targetSocietyId))
        .map((d) => ({ id: d.id, ...d.data() }) as unknown as SocietyHouseTaxFlat)
        .sort((a, b) => String(a.flat_number ?? "").localeCompare(String(b.flat_number ?? "")));
      setFlats(list);
    } catch {
      setError("Could not load house tax records. Please try again.");
    }
  }, [societyId, userId]);

  useEffect(() => {
    let active = true;
    if (loading || (role === "resident" && portal.loading)) return;
    if (!allowed) {
      const fallback = isTenantView ? "/my-maintenance" : isCommittee(role) ? "/dashboard" : "/my-flat";
      void navigate({ to: societyPath(fallback, activeSlug) as never, replace: true });
      return;
    }
    if (isOwnerResident) {
      setReady(true);
      return;
    }
    setReady(false);
    void (async () => {
      await load();
      if (active) setReady(true);
    })();
    return () => { active = false; };
  }, [loading, portal.loading, role, allowed, isTenantView, isOwnerResident, activeSlug, load, navigate]);

  if (loading || (role === "resident" && portal.loading) || !allowed || !ready) {
    return <PageLoader title="Loading house tax…" />;
  }

  if (isOwnerResident) {
    return (
      <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
        <div className="mx-auto max-w-4xl space-y-5">
          <PageHero
            eyebrow={societyName ?? "Your flat"}
            title="House Tax"
            subtitle="Municipal tax receipts, property tax number, and due reminders for your flat."
          />
          {userId ? <HouseTaxCard userId={userId} /> : null}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <PageHero
          eyebrow={societyName ?? "Your apartment"}
          title="House Tax Tracker"
          subtitle="Municipal house tax compliance across all flats in your society."
          actions={
            <Button asChild size="sm" className="rounded-xl bg-white/15 px-3 text-xs font-bold text-white hover:bg-white/25">
              <Link to={societyPath("/flats", activeSlug) as never}>Flats &amp; Residents</Link>
            </Button>
          }
        />

        {error ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Notice tone="error">{error}</Notice>
            <Button variant="outline" onClick={() => void load()}>Retry</Button>
          </div>
        ) : null}

        {!flats.length && !error ? (
          <Panel className="mt-6">
            <p className="text-sm text-muted-foreground">No flats added to this society yet.</p>
          </Panel>
        ) : (
          <PresidentHouseTax
            flats={flats}
            societyId={resolvedSocietyId}
            societyName={societyName}
            standalone
          />
        )}
      </div>
    </main>
  );
}

/** Standalone personal House Tax page so committee members and owners manage their own flat separately. */
export function MyHouseTaxPage() {
  const { role, loading, userId, societyName } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const navigate = useNavigate();
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";

  useEffect(() => {
    if (loading || (role === "resident" && portal.loading)) return;
    if (isTenantView) {
      void navigate({ to: societyPath("/my-maintenance", activeSlug) as never, replace: true });
    }
  }, [loading, portal.loading, role, isTenantView, activeSlug, navigate]);

  if (loading || (role === "resident" && portal.loading) || isTenantView) {
    return <PageLoader title="Loading your house tax…" />;
  }

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <PageHero
          eyebrow={societyName ?? "Your flat"}
          title="My House Tax"
          subtitle="Municipal tax receipts, property tax number, and due reminders for your own flat."
        />
        {userId ? <HouseTaxCard userId={userId} /> : null}
      </div>
    </main>
  );
}
