import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bell, MessageSquare, UserPlus } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { canDecideModule } from "@/lib/permissions";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { loadSocietyDocs } from "@/lib/society-db";
import { loadSocietyFinancialReports, loadSocietyHasSecretary, reportNeedsUserAction } from "@/lib/financial-reports";

export function ApprovalNotification() {
  const { role, userId } = useSessionRole();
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
          role === "president"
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
  return (
    <>
      {count > 0 && (
        <Link to="/approvals" className="flex items-center gap-3 border-b border-border bg-accent px-5 py-3 text-sm text-accent-foreground">
          <Bell className="size-4 shrink-0" />
          <span>{count} {count === 1 ? "change" : "changes"} {role === "president" ? "need your approval" : "waiting for President approval"}</span>
        </Link>
      )}
      {reportCount > 0 && (
        <Link to="/approvals" className="flex items-center gap-3 border-b border-border bg-accent/80 px-5 py-3 text-sm font-medium text-accent-foreground">
          <Bell className="size-4 shrink-0" />
          <span>{reportCount} financial {reportCount === 1 ? "report" : "reports"} waiting for your review{role === "president" ? " / approval" : ""}</span>
        </Link>
      )}
      {complaintCount > 0 && (
        <Link to="/complaints" className="flex items-center gap-3 border-b border-border bg-accent/70 px-5 py-3 text-sm font-medium text-accent-foreground">
          <MessageSquare className="size-4 shrink-0" />
          <span>{complaintCount} resident {complaintCount === 1 ? "complaint" : "complaints"} waiting for committee review</span>
        </Link>
      )}
      {role === "president" && regCount > 0 && (
        <Link to="/dashboard" className="flex items-center gap-3 border-b border-sidebar-border bg-sidebar-accent px-5 py-3 text-sm font-medium text-sidebar-accent-foreground">
          <UserPlus className="size-4 shrink-0" />
          <span>{regCount} self-onboarded flat {regCount === 1 ? "submission" : "submissions"} waiting for your review</span>
        </Link>
      )}
    </>
  );
}