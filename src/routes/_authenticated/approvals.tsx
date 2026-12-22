import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { Field, Modal, Notice, PageHero, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fetchUserRole, loadTreasurerUserIds, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { approvalModules } from "@/lib/approval-fields";
import { type ApprovalAction, type ApprovalModule, saveAdministrativeChange } from "@/lib/approval";
import { approveOwnerLogin } from "@/lib/approvals.functions";
import type { Json } from "@/lib/db-types";
import { RecurringEntryDocuments } from "@/components/recurring-expenses";
import { FlatRegistrations } from "@/components/flat-registrations";
import { PaymentProofModal, type PaymentProofTarget } from "@/components/payment-proof-modal";
import { rupees, shortDate } from "@/lib/format";
import { canConfirmPayments, canDecideModule, canDecidePayment, isCommittee } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { assignRoleByEmail } from "@/lib/role-assignment.functions";
import { canApproveFinancialReport, loadSocietyFinancialReports, loadSocietyHasSecretary, reportNeedsUserAction, transitionFinancialReport, type SocietyFinancialReport } from "@/lib/financial-reports";
import { loadSocietyDocs, societyDocRef } from "@/lib/society-db";
import { downloadReport, reportFileName, reportPdf, reportPeriod, reportPeriodLabel } from "@/lib/report-downloads";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

type OpenComplaintRow = {
  id: string;
  title: string;
  category: string;
  status: string;
  flat_id: string;
  flat_number: string;
  owner_id: string;
  submitted_at: string;
  reopen_requested: boolean;
};

type PendingPaymentRow = {
  id: string;
  flat_id: string;
  flat_number: string;
  amount: number;
  method: string;
  paid_on: string;
  reference: string | null;
};

type ProposalRow = {
  id: string;
  society_id: string | null;
  module: string;
  action: string;
  record_key: string;
  status: string;
  submitted_by: string;
  submitted_email: string;
  submitted_at: string;
  previous_values: Json | null;
  proposed_values: Json | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_comment: string | null;
};

type AuditRow = {
  id: string;
  proposal_id: string;
  event: string;
  occurred_at: string;
  actor_id: string;
  comment: string | null;
  proposed_values: Json | null;
};

const options = queryOptions({
  queryKey: ["approval-history"],
  queryFn: async () => {
    const user = await getFirebaseUser();
    if (!user) return { allowed: false, proposals: [] as ProposalRow[], audit: [] as AuditRow[], names: {} as Record<string, string>, pendingPayments: [] as PendingPaymentRow[], pendingReports: [] as SocietyFinancialReport[], openComplaints: [] as OpenComplaintRow[], hasSecretary: false, societyCity: null as string | null };
    const { role, societyId } = await fetchUserRole(user.uid);
    if (!isCommittee(role) || !societyId) return { allowed: isCommittee(role), proposals: [] as ProposalRow[], audit: [] as AuditRow[], names: {} as Record<string, string>, pendingPayments: [] as PendingPaymentRow[], pendingReports: [] as SocietyFinancialReport[], openComplaints: [] as OpenComplaintRow[], hasSecretary: false, societyCity: null as string | null };
    const db = getFirebaseFirestore();
    const [pSnap, aSnap, profSnap, paySnap, flatSnap, treasurerIds, allReports, hasSecretary, socSnap, cmpDocs] = await Promise.all([
      getDocs(query(collection(db, "change_proposals"), where("society_id", "==", societyId))),
      getDocs(query(collection(db, "change_audit"), where("society_id", "==", societyId))).catch(() => null),
      getDocs(collection(db, "profiles")).catch(() => null),
      canConfirmPayments(role) || role === "president"
        ? getDocs(query(collection(db, "payments"), where("society_id", "==", societyId))).catch(() => null)
        : Promise.resolve(null),
      getDocs(query(collection(db, "flats"), where("society_id", "==", societyId))).catch(() => null),
      canConfirmPayments(role) || role === "president"
        ? loadTreasurerUserIds(societyId)
        : Promise.resolve(new Set<string>()),
      loadSocietyFinancialReports(societyId).catch(() => [] as SocietyFinancialReport[]),
      loadSocietyHasSecretary(societyId),
      getDoc(doc(db, "societies", societyId)).catch(() => null),
      role === "president" || role === "secretary" || role === "admin"
        ? loadSocietyDocs("complaints", societyId).catch(() => [])
        : Promise.resolve([]),
    ]);
    const flatNumbers: Record<string, string> = {};
    const flatOwners: Record<string, string | null> = {};
    const flatTenants: Record<string, string | null> = {};
    flatSnap?.docs.forEach((d) => {
      flatNumbers[d.id] = String(d.data()["flat_number"] ?? "Flat");
      flatOwners[d.id] = typeof d.data()["resident_user_id"] === "string" ? d.data()["resident_user_id"] : null;
      flatTenants[d.id] = typeof d.data()["tenant_user_id"] === "string" ? d.data()["tenant_user_id"] : null;
    });
    const pendingPayments: PendingPaymentRow[] = (paySnap?.docs ?? [])
      .filter((d) => {
        const data = d.data();
        if (data["status"] !== "pending") return false;
        if (!belongsToSociety(data["society_id"], societyId)) return false;
        const flatId = String(data["flat_id"] ?? "");
        return canDecidePayment(
          role,
          {
            recorded_by: typeof data["recorded_by"] === "string" ? data["recorded_by"] : null,
            flat_owner_user_id: flatOwners[flatId] ?? null,
            flat_tenant_user_id: flatTenants[flatId] ?? null,
            requires_president_approval: data["requires_president_approval"] === true,
          },
          user.uid,
          treasurerIds,
        );
      })
      .map((d) => {
        const data = d.data();
        const flatId = String(data["flat_id"] ?? "");
        return {
          id: d.id,
          flat_id: flatId,
          flat_number: flatNumbers[flatId] ?? "Flat",
          amount: Number(data["amount"] ?? 0),
          method: String(data["method"] ?? "upi"),
          paid_on: String(data["paid_on"] ?? ""),
          reference: typeof data["reference"] === "string" ? data["reference"] : null,
        };
      })
      .sort((a, b) => b.paid_on.localeCompare(a.paid_on));
    const names: Record<string, string> = {};
    profSnap?.docs.forEach((d) => {
      const fn = d.data()["full_name"];
      if (typeof fn === "string" && fn.trim()) names[d.id] = fn.trim();
    });
    const proposals: ProposalRow[] = pSnap.docs
      .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          society_id: typeof data["society_id"] === "string" ? data["society_id"] : null,
          module: String(data["module"] ?? ""),
          action: String(data["action"] ?? ""),
          record_key: String(data["target_key"] ?? data["record_key"] ?? ""),
          status: String(data["status"] ?? "pending"),
          submitted_by: String(data["submitted_by"] ?? ""),
          submitted_email: String(data["submitted_email"] ?? ""),
          submitted_at: String(data["submitted_at"] ?? ""),
          previous_values: (data["previous_values"] as Json) ?? null,
          proposed_values: (data["proposed_values"] as Json) ?? null,
          reviewed_at: typeof data["reviewed_at"] === "string" ? data["reviewed_at"] : null,
          reviewed_by: typeof data["reviewed_by"] === "string" ? data["reviewed_by"] : null,
          review_comment: typeof data["review_comment"] === "string" ? data["review_comment"] : null,
        };
      })
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
    const audit: AuditRow[] = (aSnap?.docs ?? [])
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          proposal_id: String(data["proposal_id"] ?? ""),
          event: String(data["event"] ?? ""),
          occurred_at: String(data["occurred_at"] ?? ""),
          actor_id: String(data["actor_id"] ?? ""),
          comment: typeof data["comment"] === "string" ? data["comment"] : null,
          proposed_values: (data["proposed_values"] as Json) ?? null,
        };
      })
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
    const pendingReports = allReports.filter((r) => ["submitted", "reviewed"].includes(r.status));
    const openComplaints: OpenComplaintRow[] = cmpDocs
      .filter((d) => {
        const c = d.data();
        return belongsToSociety(c["society_id"], societyId) && (c["status"] === "Submitted" || Boolean(c["reopen_requested"]));
      })
      .map((d) => {
        const c = d.data();
        const flatId = String(c["flat_id"] ?? "");
        return {
          id: d.id,
          title: String(c["title"] ?? "Complaint"),
          category: String(c["category"] ?? "Other"),
          status: String(c["status"] ?? "Submitted"),
          flat_id: flatId,
          flat_number: flatNumbers[flatId] ?? "Flat",
          owner_id: String(c["owner_id"] ?? ""),
          submitted_at: String(c["submitted_at"] ?? ""),
          reopen_requested: Boolean(c["reopen_requested"]),
        };
      })
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
    const societyCity = socSnap?.exists() && typeof socSnap.data()["city"] === "string" ? socSnap.data()["city"] : null;
    return { allowed: true, proposals, audit, names, pendingPayments, pendingReports, openComplaints, hasSecretary, societyCity };
  },
});
export const Route = createFileRoute("/_authenticated/approvals")({
  head: () => ({ meta: [
    { title: "President approvals and history — SadanCloud" },
    { name: "description", content: "Review proposed apartment changes and their decision history." },
    { property: "og:title", content: "President approvals and history — SadanCloud" },
    { property: "og:description", content: "Secretary proposals, President decisions and change history." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(options),
  component: Approvals,
});

function Values({ value, names = {} }: { value: Json | null; names?: Record<string, string> }) {
  const show = (v: unknown) => typeof v === "string" && names[v] ? names[v] : String(v);
  if (value === null) return <p className="text-sm text-muted-foreground">No record</p>;
  if (typeof value !== "object" || Array.isArray(value)) return <p className="break-words text-sm">{JSON.stringify(value)}</p>;
  return <dl className="space-y-2 text-sm">{Object.entries(value).map(([key, v]) => <div key={key}><dt className="text-muted-foreground">{approvalModules.flatMap((m) => m.fields).find((f) => f.key === key)?.label ?? ({ flat_id: "Flat", owner_id: "Raised by", resident_user_id: "Owner" } as Record<string, string>)[key] ?? key.replaceAll("_", " ")}</dt><dd className="break-words font-medium">{v === null ? "—" : typeof v === "object" ? JSON.stringify(v) : show(v)}</dd></div>)}</dl>;
}

function Approvals() {
  const { role, userId, email, societyId, societyName } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const { data, refetch } = useSuspenseQuery({
    ...options,
    queryKey: ["approval-history", societyId ?? "none"],
  });
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [composing, setComposing] = useState(false);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [proofTarget, setProofTarget] = useState<PaymentProofTarget | null>(null);
  const approveLogin = useServerFn(approveOwnerLogin);
  if (!data.allowed) return <main className="p-8"><Notice tone="error">Administrative access is required to view these changes.</Notice></main>;
  async function decidePayment(paymentId: string, confirmed: boolean) {
    setBusy(paymentId); setError("");
    try {
      await updateDoc(doc(getFirebaseFirestore(), "payments", paymentId), {
        status: confirmed ? "confirmed" : "rejected",
        updated_at: new Date().toISOString(),
      });
      triggerPush({ eventType: "payment_decided", eventId: paymentId });
      await refetch();
      window.dispatchEvent(new Event("approvals-changed"));
    } catch { setError("Could not update this payment. Please try again."); }
    finally { setBusy(null); }
  }
  async function decideReport(report: SocietyFinancialReport, action: "review" | "approve" | "reject") {
    setBusy(report.id); setError("");
    try {
      await transitionFinancialReport(report, action, { role, userId, email, societyId });
      await refetch();
    } catch {
      setError("Could not update this financial report. Refresh and verify its current status.");
    } finally {
      setBusy(null);
    }
  }
  const shown = data.proposals.filter((p) => (status === "all" || p.status === status) && JSON.stringify([p, data.audit.filter((a) => a.proposal_id === p.id)]).toLowerCase().includes(search.toLowerCase()));
  async function decide(id: string, approve: boolean, action: string) {
    setBusy(id); setError("");
    try {
      const comment = comments[id] ?? "";
      if (approve && action === "create_login") {
        const result = await approveLogin({ data: { id, comment, password: passwords[id] ?? "" } });
        if (!result.ok) { setError(result.error); return; }
      } else {
        const proposal = data.proposals.find((p) => p.id === id);
        if (!proposal) { setError("Proposal not found."); return; }
        const db = getFirebaseFirestore();
        const now = new Date().toISOString();
        if (approve && proposal.proposed_values && typeof proposal.proposed_values === "object" && !Array.isArray(proposal.proposed_values)) {
          const col = proposal.module === "society_settings" ? "society_settings" : proposal.module;
          const docId = proposal.module === "society_settings" ? "current" : proposal.record_key;
          if (proposal.action === "delete" && docId) {
            const { backupAndDelete } = await import("@/lib/recycle-bin");
            await backupAndDelete({
              societyId: proposal.society_id ?? null,
              collectionName: col,
              docId,
              useSocietySubcol: col === "announcements",
              label: `${proposal.module} · ${docId}`,
            });
          } else if (proposal.action === "create") {
            if (proposal.module === "fund_years" && docId) {
              const { societyFundYearRef } = await import("@/lib/society-db");
              await setDoc(societyFundYearRef(docId, proposal.society_id), { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), fy_start: Number(docId), updated_at: now }, { merge: true });
            } else if (docId) await setDoc(doc(db, col, docId), { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), updated_at: now }, { merge: true });
            else await addDoc(collection(db, col), { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), created_at: now, updated_at: now });
          } else if (proposal.action === "update" && docId) {
            if (proposal.module === "fund_years") {
              const { societyFundYearRef } = await import("@/lib/society-db");
              await setDoc(societyFundYearRef(docId, proposal.society_id), { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), fy_start: Number(docId), updated_at: now }, { merge: true });
            } else if (proposal.module === "society_settings") {
              const { saveSocietySettings, upsertMaintenanceRate } = await import("@/lib/configuration");
              await saveSocietySettings(proposal.proposed_values, proposal.society_id);
              if (typeof proposal.proposed_values["effective_month"] === "string" && Number(proposal.proposed_values["monthly_amount"]) > 0) {
                await upsertMaintenanceRate(
                  String(proposal.proposed_values["effective_month"]),
                  {
                    monthly_amount: Number(proposal.proposed_values["monthly_amount"]),
                    due_day: Number(proposal.proposed_values["due_day"] ?? 1),
                    fy_start_month: Number(proposal.proposed_values["fy_start_month"] ?? 4),
                  },
                  proposal.society_id,
                );
              }
            } else if (proposal.module === "complaints") {
              const rootRef = doc(db, "complaints", docId);
              const rootSnap = await getDoc(rootRef).catch(() => null);
              const targetRef = rootSnap?.exists() ? rootRef : societyDocRef("complaints", docId, proposal.society_id);
              await setDoc(targetRef, { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), reopen_requested: false, updated_at: now }, { merge: true });
            } else {
              await setDoc(doc(db, col, docId), { ...proposal.proposed_values, ...(proposal.society_id ? { society_id: proposal.society_id } : {}), updated_at: now }, { merge: true });
            }
          }
        }
        await updateDoc(doc(db, "change_proposals", id), {
          status: approve ? "approved" : "rejected",
          reviewed_at: now,
          reviewed_by: userId ?? null,
          review_comment: comment,
        });
        if (proposal.module === "complaints" && proposal.record_key) {
          await addDoc(collection(db, "complaint_events"), {
            ...(proposal.society_id ? { society_id: proposal.society_id } : {}),
            complaint_id: proposal.record_key,
            event: approve ? "proposal approved" : "proposal rejected",
            actor_id: userId ?? "",
            occurred_at: now,
            comment: comment || null,
            previous_values: proposal.previous_values,
            proposed_values: proposal.proposed_values,
          }).catch(() => {});
          window.dispatchEvent(new Event("complaints-changed"));
        }
        await addDoc(collection(db, "change_audit"), {
          ...(proposal.society_id ? { society_id: proposal.society_id } : {}),
          proposal_id: id,
          event: approve ? "applied" : "rejected",
          occurred_at: now,
          actor_id: userId ?? "",
          comment: comment || null,
          proposed_values: proposal.proposed_values,
        });
      }
      setPasswords((prev) => { const next = { ...prev }; delete next[id]; return next; });
      const decidedProposal = data.proposals.find((p) => p.id === id);
      if (decidedProposal?.submitted_by) {
        triggerPush({
          eventType: "approval_decided",
          eventId: id,
          recipientId: decidedProposal.submitted_by,
          title: `Request ${approve ? "approved" : "rejected"}`,
          body: `Your ${decidedProposal.action.replaceAll("_", " ")} in ${decidedProposal.module.replaceAll("_", " ")} was ${approve ? "approved" : "rejected"}.`,
        });
      }
      await refetch(); window.dispatchEvent(new Event("approvals-changed"));
    } catch { setError("Could not decide this proposal. Please try again."); }
    finally { setBusy(null); }
  }
  return <main className="min-h-screen px-3 py-4 md:px-10 md:py-8"><div className="mx-auto max-w-5xl space-y-5">
    <PageHero
      eyebrow={societyName ?? "Your apartment"}
      title={role === "president" || role === "treasurer" ? "Pending Approvals" : role === "admin" ? "Proposals / History" : "My proposed changes"}
      subtitle="Review, confirm or audit committee & payment proposals."
      actions={role === "secretary" ? <Button type="button" size="sm" onClick={() => setComposing(true)} className="rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300">Propose a change</Button> : null}
    />
    <Panel className="p-4">
      <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><Field label="Search history" value={search} onChange={(e) => setSearch(e.target.value)} /></div><QuietButton onClick={() => refetch()}>Refresh</QuietButton></div>
      <div className="mt-4 flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">{["pending", "approved", "rejected", "all"].map((s) => <button key={s} type="button" onClick={() => setStatus(s)} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${s === status ? "bg-[#13234a] text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>{s === "all" ? "All history" : s[0]?.toUpperCase() + s.slice(1)} ({data.proposals.filter((p) => s === "all" || p.status === s).length})</button>)}</div>
    </Panel>
    {error ? <Notice tone="error">{error}</Notice> : null}
    {status === "pending" ? <FlatRegistrations mode="approvals" onApproved={() => void refetch()} /> : null}
    {(canConfirmPayments(role) || role === "president") && status === "pending" && data.pendingPayments.length > 0 ? (
      <Panel className="mb-6">
        <h2 className="text-lg font-semibold">Payments waiting for confirmation ({data.pendingPayments.length})</h2>
        <ul className="mt-3 divide-y divide-border">
          {data.pendingPayments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-semibold">Flat {p.flat_number} · {rupees(p.amount)}</p>
                <p className="text-xs text-muted-foreground">
                  {p.method === "upi" ? "UPI / PhonePe" : "Cash"} · Reference {p.reference || "—"} · {shortDate(p.paid_on)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.method === "upi" && (
                  <QuietButton
                    onClick={() =>
                      setProofTarget({
                        paymentId: p.id,
                        flatId: p.flat_id,
                        paidOn: p.paid_on,
                        flatNumber: p.flat_number,
                        amount: p.amount,
                        reference: p.reference,
                      })
                    }
                  >
                    View proof
                  </QuietButton>
                )}
                <PrimaryButton disabled={busy !== null} onClick={() => decidePayment(p.id, true)}>Confirm</PrimaryButton>
                <QuietButton disabled={busy !== null} onClick={() => decidePayment(p.id, false)}>Not received</QuietButton>
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    ) : null}
    {status === "pending" && data.pendingReports.length > 0 ? (
      <Panel className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Financial reports waiting for review &amp; approval ({data.pendingReports.length})</h2>
          <Link to={societyPath("/dashboard", activeSlug) as never} className="text-sm font-semibold text-primary underline">Open on Dashboard</Link>
        </div>
        <ul className="mt-3 divide-y divide-border">
          {data.pendingReports.map((r) => {
            const canReview =
              (role === "president" || role === "secretary") &&
              reportNeedsUserAction(r, role, userId, data.hasSecretary) &&
              !(role === "president" ? r.president_reviewed_at : r.secretary_reviewed_at);
            const canApprove = canApproveFinancialReport(r, role, userId, data.hasSecretary);
            const canReject = role === "president" && r.prepared_by !== userId;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {reportPeriodLabel(r)} ({r.period_type}) · {reportPeriod(r)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Prepared by {data.names[r.prepared_by] ?? r.prepared_email} · Income {rupees(r.snapshot?.totalIncome ?? 0)} · Expenses {rupees(r.snapshot?.totalExpenses ?? 0)} · Closing {rupees(r.snapshot?.closingBalance ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Secretary: {r.secretary_reviewed_at ? `Reviewed ${shortDate(r.secretary_reviewed_at)}` : "Pending"} · President: {r.president_reviewed_at ? `Reviewed ${shortDate(r.president_reviewed_at)}` : "Pending"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <QuietButton
                    disabled={busy !== null}
                    onClick={async () => {
                      const blob = await reportPdf(r, societyName, data.societyCity);
                      downloadReport(new Blob([blob], { type: "application/pdf" }), reportFileName(r, "pdf", societyName));
                    }}
                  >
                    Download PDF
                  </QuietButton>
                  {canReview && <QuietButton disabled={busy !== null} onClick={() => decideReport(r, "review")}>Mark reviewed</QuietButton>}
                  {canApprove && <PrimaryButton disabled={busy !== null} onClick={() => decideReport(r, "approve")}>Approve report</PrimaryButton>}
                  {role === "president" && r.status === "reviewed" && Boolean(r.president_reviewed_at) && data.hasSecretary && !r.secretary_reviewed_at && r.prepared_by !== userId && (
                    <span className="self-center text-xs font-medium text-muted-foreground">Waiting for Secretary review</span>
                  )}
                  {canReject && <QuietButton disabled={busy !== null} onClick={() => decideReport(r, "reject")}>Reject</QuietButton>}
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
    ) : null}
    {status === "pending" && data.openComplaints.length > 0 ? (
      <Panel className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Resident complaints waiting for committee review ({data.openComplaints.length})</h2>
          <Link to={societyPath("/complaints", activeSlug) as never} className="text-sm font-semibold text-primary underline">Open Complaints</Link>
        </div>
        <ul className="mt-3 divide-y divide-border">
          {data.openComplaints.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{c.title}</p>
                <p className="text-xs text-muted-foreground">
                  Flat {c.flat_number} · {data.names[c.owner_id] ?? "Resident"} · {c.category} · {c.reopen_requested ? "Reopening requested" : c.status}
                </p>
              </div>
              <Link
                to={societyPath("/complaints", activeSlug) as never}
                className="inline-flex items-center rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-accent"
              >
                Review
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
    ) : null}
    {!shown.length && !(status === "pending" && data.openComplaints.length > 0) && !(status === "pending" && data.pendingReports.length > 0) && !((canConfirmPayments(role) || role === "president") && status === "pending" && data.pendingPayments.length > 0) ? <p className="py-8 text-muted-foreground">No {status === "all" ? "recorded" : status} changes.</p> : null}
    <div className="space-y-5">{shown.map((p) => <Panel key={p.id}>
      <div className="flex flex-wrap justify-between gap-2"><h2 className="text-lg font-semibold">{approvalModules.find((m) => m.value === p.module)?.label ?? p.module} · {p.action.replaceAll("_", " ")}</h2><span className="text-sm font-semibold">{p.status}</span></div>
      <p className="mt-2 break-words text-sm text-muted-foreground">Submitted by {data.names[p.submitted_by] ?? p.submitted_email} · {new Date(p.submitted_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p>
      <p className="break-words text-xs text-muted-foreground">Record: {data.names[p.record_key] ?? p.record_key}</p>
      <div className="mt-5 grid gap-6 md:grid-cols-2"><section><h3 className="mb-3 font-semibold">Previous values</h3><Values value={p.previous_values} names={data.names} /></section><section><h3 className="mb-3 font-semibold">Proposed values</h3><Values value={p.proposed_values} names={data.names} /></section></div>
      {p.module === "recurring_entries" ? <RecurringEntryDocuments entryId={p.record_key} /> : null}
      {canDecideModule(role, p.module) && p.status === "pending" && p.submitted_by !== userId ? <div className="mt-5 space-y-3"><Field label="Comment (required when rejecting)" value={comments[p.id] ?? ""} onChange={(e) => setComments({ ...comments, [p.id]: e.target.value })} />{p.action === "create_login" ? <Field label="Temporary password (new owners only)" type="password" autoComplete="new-password" value={passwords[p.id] ?? ""} onChange={(e) => setPasswords({ ...passwords, [p.id]: e.target.value })} /> : null}<div className="flex gap-3"><PrimaryButton disabled={busy !== null} onClick={() => decide(p.id, true, p.action)}>Approve</PrimaryButton><QuietButton disabled={busy !== null} onClick={() => decide(p.id, false, p.action)}>Reject</QuietButton></div></div> : null}
      {p.reviewed_at ? <p className="mt-5 break-words text-sm">{p.status === "rejected" ? "Rejection reason" : "Reviewer comment"}: {p.review_comment || "No comment"} · {new Date(p.reviewed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST · Reviewer {(p.reviewed_by && data.names[p.reviewed_by]) || p.reviewed_by}</p> : null}
      <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold">Audit history</summary><ul className="mt-3 space-y-3">{data.audit.filter((a) => a.proposal_id === p.id).map((a) => <li key={a.id} className="break-words">{a.event} · {new Date(a.occurred_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST · {data.names[a.actor_id] ?? a.actor_id}{a.comment ? ` · ${a.comment}` : ""}{a.event === "applied" ? <Values value={a.proposed_values} names={data.names} /> : null}</li>)}</ul></details>
    </Panel>)}</div>
    {composing ? <ProposalForm onClose={() => setComposing(false)} onSaved={async () => { setComposing(false); setStatus("pending"); await refetch(); }} /> : null}
    {proofTarget ? <PaymentProofModal target={proofTarget} onClose={() => setProofTarget(null)} /> : null}
  </div></main>;
}

function ProposalForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const assignRole = useServerFn(assignRoleByEmail);
  const [module, setModule] = useState<ApprovalModule>("flats");
  const [action, setAction] = useState<ApprovalAction>("update");
  const [key, setKey] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const moduleInfo = approvalModules.find((m) => m.value === module);
  const fields = action === "create_login" ? [{ key: "email", label: "Owner email", type: "email", options: undefined }] : moduleInfo?.fields ?? [];
  const selectClass = "mt-1.5 w-full rounded-xl border border-input bg-muted px-4 py-3 text-foreground";
  return <Modal title="Propose a change" onClose={onClose}><form className="space-y-4" onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setError("");
    if (module === "user_roles") {
      const chosen = values['role'];
      if (chosen !== "resident" && chosen !== "secretary" && chosen !== "treasurer" && chosen !== "president") { setError("Select a role."); setBusy(false); return; }
      try { const result = await assignRole({ data: { email: key.trim(), role: chosen } }); if (!result.ok) { setError(result.error); return; } window.dispatchEvent(new Event("approvals-changed")); await onSaved(); }
      catch { setError("Could not submit this role change. Please try again."); } finally { setBusy(false); }
      return;
    }
    const proposed: Record<string, Json> = {};
    for (const f of fields) if (values[f.key] !== undefined) {
      const value = values[f.key] ?? "";
      proposed[f.key] = value === "" ? null : f.type === "number" ? Number(value) : ["published", "deleted"].includes(f.key) ? value === "true" : value;
    }
    const result = await saveAdministrativeChange({ module, action, key: module === "society_settings" ? "true" : key, values: action === "delete" ? {} : proposed }, async () => ({ error: { message: "Only Secretary proposals are supported here." } }));
    setBusy(false); if (result.error) { setError(result.error.message); return; } await onSaved();
  }}>
    <label className="block text-sm font-medium">Section<select className={selectClass} value={module} onChange={(e) => { const m = e.target.value as ApprovalModule; setModule(m); setAction(m === "user_roles" ? "set_role" : "update"); setValues({}); setKey(""); }}>{approvalModules.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></label>
    {module !== "user_roles" ? <label className="block text-sm font-medium">Change<select className={selectClass} value={action} onChange={(e) => { setAction(e.target.value as ApprovalAction); setValues({}); }}>{["create", "update", "delete", ...(module === "flats" ? ["create_login"] : [])].map((a) => <option key={a} value={a}>{a.replaceAll("_", " ")}</option>)}</select></label> : null}
    {(action !== "create" || module === "fund_years") && module !== "society_settings" ? <Field label={module === "fund_years" ? "Financial year starting year" : module === "user_roles" ? "Email Address" : "Record ID"} type={module === "user_roles" ? "email" : "text"} value={key} required onChange={(e) => setKey(e.target.value)} /> : null}
    {action !== "delete" ? fields.map((f) => <div key={f.key}>{f.options ? <label className="block text-sm font-medium">{f.label}<select className={selectClass} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}><option value="">Unchanged</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></label> : <Field label={f.label} type={f.type ?? "text"} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />}</div>) : null}
    {error ? <Notice tone="error">{error}</Notice> : null}<PrimaryButton type="submit" className="w-full" disabled={busy}>{busy ? "Submitting…" : "Submit for President approval"}</PrimaryButton>
  </form></Modal>;
}