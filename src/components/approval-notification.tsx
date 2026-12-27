import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ClipboardCheck, MessageSquare, UserPlus, type LucideIcon } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { canDecideModule } from "@/lib/permissions";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { loadSocietyDocs } from "@/lib/society-db";
import { loadSocietyFinancialReports, loadSocietyHasSecretary, reportNeedsUserAction } from "@/lib/financial-reports";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

/** Style 1 PhonePe white action card with left accent bar, shared across top committee/complaint alerts. */
export function ActionNotificationCard({
  to,
  search,
  title,
  detail,
  ctaLabel = "Review →",
  count,
  icon: Icon = ClipboardCheck,
  accentClass = "border-l-[#13234a]",
  iconClass = "bg-sky-50 text-[#13234a]",
}: {
  to: string;
  search?: Record<string, string | undefined>;
  title: string;
  detail: string;
  ctaLabel?: string;
  count?: number;
  icon?: LucideIcon;
  accentClass?: string;
  iconClass?: string;
}) {
  return (
    <Link
      to={to as never}
      search={search as never}
      className={`flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 border-l-4 ${accentClass} bg-white px-3.5 py-2.5 shadow-sm transition-colors hover:bg-slate-50`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className={`relative flex size-9 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
          <Icon className="size-4" aria-hidden="true" />
          {count && count > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white bg-rose-500 px-1 text-[9px] font-extrabold text-white">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </div>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-[#13234a]">{title}</p>
          <p className="truncate text-[11px] leading-snug text-slate-600">{detail}</p>
        </div>
      </div>
      <span className="inline-flex h-8 shrink-0 items-center rounded-xl bg-[#13234a] px-3 text-xs font-bold text-white">
        {ctaLabel}
      </span>
    </Link>
  );
}

export function ApprovalNotification() {
  const { role, userId } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const [count, setCount] = useState(0);
  const [reportCount, setReportCount] = useState(0);
  const [regCount, setRegCount] = useState(0);
  const [complaintCount, setComplaintCount] = useState(0);
  useEffect(() => {
    if (role !== "president" && role !== "secretary") return;
    let active = true;
    const refresh = async () => {
      try {
        const db = getFirebaseFirestore();
        const { societyId } = userId ? await fetchUserRole(userId) : { societyId: null };
        if (!societyId) {
          if (active) { setCount(0); setReportCount(0); setRegCount(0); setComplaintCount(0); }
          return;
        }
        const [propSnap, regSnap, repList, hasSecretary, cmpDocs] = await Promise.all([
          getDocs(query(collection(db, "change_proposals"), where("society_id", "==", societyId))),
          role === "president" || role === "secretary"
            ? getDocs(query(collection(db, "flat_registrations"), where("society_id", "==", societyId)))
            : Promise.resolve(null),
          loadSocietyFinancialReports(societyId).catch(() => []),
          loadSocietyHasSecretary(societyId),
          loadSocietyDocs("complaints", societyId).catch(() => []),
        ]);
        if (!active) return;
        const pendingCount = propSnap.docs.filter((d) => {
          const data = d.data();
          if (data["status"] !== "pending") return false;
          if (!belongsToSociety(data["society_id"], societyId)) return false;
          if (role === "president") {
            return canDecideModule("president", String(data["module"] ?? "")) && String(data["submitted_by"] ?? "") !== userId;
          }
          return String(data["submitted_by"] ?? "") === userId;
        }).length;
        setCount(pendingCount);
        setReportCount(repList.filter((r) => reportNeedsUserAction(r, role, userId, hasSecretary)).length);
        if (regSnap) {
          const pendingRegs = regSnap.docs.filter((d) => d.data()["status"] === "pending" && belongsToSociety(d.data()["society_id"], societyId)).length;
          setRegCount(pendingRegs);
        }
        const openComplaints = cmpDocs.filter((d) => {
          const data = d.data();
          return data["status"] === "Submitted" || Boolean(data["reopen_requested"]);
        }).length;
        setComplaintCount(openComplaints);
      } catch {
        if (active) {
          setCount(0);
          setReportCount(0);
          setRegCount(0);
          setComplaintCount(0);
        }
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("approvals-changed", refresh);
    window.addEventListener("registrations-changed", refresh);
    window.addEventListener("complaints-changed", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("approvals-changed", refresh);
      window.removeEventListener("registrations-changed", refresh);
      window.removeEventListener("complaints-changed", refresh);
    };
  }, [role, userId]);
  if ((!count && !reportCount && !regCount && !complaintCount) || (role !== "president" && role !== "secretary")) return null;

  const cards: Array<{
    key: string;
    to: string;
    search?: Record<string, string | undefined>;
    title: string;
    detail: string;
    ctaLabel: string;
    count: number;
    icon: LucideIcon;
  }> = [];

  if (count > 0 || reportCount > 0) {
    const detail =
      count > 0 && reportCount > 0
        ? `${reportCount} financial ${reportCount === 1 ? "report" : "reports"} & ${count} ${count === 1 ? "change" : "changes"} waiting for review`
        : reportCount > 0
          ? `${reportCount} financial ${reportCount === 1 ? "report" : "reports"} waiting for your review${role === "president" ? " / approval" : ""}`
          : `${count} ${count === 1 ? "change" : "changes"} ${role === "president" ? "need your approval" : "waiting for President approval"}`;
    cards.push({
      key: "approvals",
      to: societyPath("/approvals", activeSlug),
      title: "Committee Action Needed",
      detail,
      ctaLabel: "Review →",
      count: count + reportCount,
      icon: ClipboardCheck,
    });
  }

  if (complaintCount > 0) {
    cards.push({
      key: "complaints",
      to: societyPath("/complaints", activeSlug),
      title: "Resident Complaints",
      detail: `${complaintCount} resident ${complaintCount === 1 ? "complaint" : "complaints"} waiting for committee review`,
      ctaLabel: "Open →",
      count: complaintCount,
      icon: MessageSquare,
    });
  }

  if (role === "president" && regCount > 0) {
    cards.push({
      key: "registrations",
      to: societyPath("/dashboard", activeSlug),
      search: { view: "summary" },
      title: "New Flat Submissions",
      detail: `${regCount} self-onboarded flat ${regCount === 1 ? "submission" : "submissions"} waiting for your review`,
      ctaLabel: "Verify →",
      count: regCount,
      icon: UserPlus,
    });
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-2 px-3 pt-3 md:px-10 md:pt-4">
      {cards.map(({ key, ...cardProps }) => (
        <ActionNotificationCard key={key} {...cardProps} />
      ))}
    </div>
  );
}