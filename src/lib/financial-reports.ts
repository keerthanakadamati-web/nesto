import { doc, getDoc, updateDoc } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import type { FinancialReport } from "@/lib/report-downloads";
import { reportPeriodLabel } from "@/lib/report-downloads";
import { canDecideModule, type Role } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { backfillLegacyS1Doc, callerIsAdmin, societyDocRef } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";

export type SocietyFinancialReport = FinancialReport & {
  _fromRoot?: boolean;
  secretary_reviewed_by?: string | null;
  president_reviewed_by?: string | null;
  approved_by?: string | null;
  approved_email?: string | null;
};

/**
 * Loads reports from the active society bucket (`societies/{sid}/financial_reports`)
 * with root fallback for legacy `s1` data, tagging root docs so updates hit the right path.
 */
export async function loadSocietyFinancialReports(societyId?: string | null): Promise<SocietyFinancialReport[]> {
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) return [];
  const db = getFirebaseFirestore();
  const { collection, getDocs, query, where } = await import("firebase/firestore");
  const isAdmin = sid === "s1" ? await callerIsAdmin() : false;
  const rootQuery = isAdmin
    ? collection(db, "financial_reports")
    : query(collection(db, "financial_reports"), where("society_id", "==", sid));
  const [scopedSnap, rootSnap] = await Promise.all([
    getDocs(collection(db, "societies", sid, "financial_reports")).catch(() => null),
    getDocs(rootQuery).catch(() => null),
  ]);
  const merged = new Map<string, SocietyFinancialReport>();
  for (const d of rootSnap?.docs ?? []) {
    const data = d.data();
    if (belongsToSociety(data["society_id"], sid)) {
      if (isAdmin && sid === "s1") backfillLegacyS1Doc(d.ref, data);
      merged.set(d.id, { id: d.id, ...data, _fromRoot: true } as unknown as SocietyFinancialReport);
    }
  }
  for (const d of scopedSnap?.docs ?? []) {
    const docSoc = d.data()["society_id"];
    if (docSoc === undefined || docSoc === null || docSoc === "" || belongsToSociety(docSoc, sid)) {
      merged.set(d.id, { id: d.id, ...d.data(), _fromRoot: false } as unknown as SocietyFinancialReport);
    }
  }
  return Array.from(merged.values()).sort((a, b) =>
    String(b.generated_at ?? "").localeCompare(String(a.generated_at ?? "")),
  );
}

/** True when a non-creator Secretary or President still needs to act on a submitted report. */
export function reportNeedsUserAction(
  report: Pick<
    SocietyFinancialReport,
    "status" | "prepared_by" | "secretary_reviewed_at" | "president_reviewed_at"
  >,
  role: Role,
  userId: string | null | undefined,
  hasSecretary = true,
): boolean {
  if (!userId || !role) return false;
  if (report.status !== "submitted" && report.status !== "reviewed") return false;
  if (report.prepared_by && report.prepared_by === userId) return false;
  if (role === "secretary") return !report.secretary_reviewed_at;
  if (role === "president") {
    if (!report.president_reviewed_at) return true;
    return report.status === "reviewed" && (!hasSecretary || Boolean(report.secretary_reviewed_at));
  }
  return false;
}

/** True only for a different President after required reviews (including Secretary when present). */
export function canApproveFinancialReport(
  report: Pick<
    SocietyFinancialReport,
    "status" | "prepared_by" | "secretary_reviewed_at" | "president_reviewed_at"
  >,
  role: Role,
  userId: string | null | undefined,
  hasSecretary = true,
): boolean {
  if (role !== "president") return false;
  if (report.status !== "reviewed") return false;
  if (!report.president_reviewed_at) return false;
  if (hasSecretary && !report.secretary_reviewed_at) return false;
  if (userId && report.prepared_by === userId) return false;
  return true;
}

/** Checks if the society has at least one active Secretary so dual-review rules apply cleanly. */
export async function loadSocietyHasSecretary(societyId?: string | null): Promise<boolean> {
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) return false;
  try {
    const db = getFirebaseFirestore();
    const { collection, getDocs, query, where } = await import("firebase/firestore");
    const snap = await getDocs(query(collection(db, "user_roles"), where("society_id", "==", sid)));
    return snap.docs.some((d) => {
      const data = d.data();
      const single = data["role"] === "secretary";
      const multi = Array.isArray(data["roles"]) && data["roles"].includes("secretary");
      return single || multi;
    });
  } catch {
    return false;
  }
}

export async function transitionFinancialReport(
  report: SocietyFinancialReport,
  action: "submit" | "review" | "approve" | "reject" | "withdraw",
  ctx: {
    role: Role;
    userId: string | null | undefined;
    email?: string | null | undefined;
    societyId: string | null | undefined;
    fyMonth?: number;
  },
): Promise<void> {
  const now = new Date().toISOString();
  const statusMap: Record<typeof action, string> = {
    submit: "submitted",
    review: "reviewed",
    approve: "approved",
    reject: "rejected",
    withdraw: "withdrawn",
  };
  const extra: Record<string, unknown> = { status: statusMap[action], updated_at: now };
  if (action === "submit") extra["submitted_at"] = now;
  if (action === "review") {
    if (ctx.role === "president") {
      extra["president_reviewed_at"] = now;
      if (ctx.userId) extra["president_reviewed_by"] = ctx.userId;
    }
    if (ctx.role === "secretary") {
      extra["secretary_reviewed_at"] = now;
      if (ctx.userId) extra["secretary_reviewed_by"] = ctx.userId;
    }
  }
  if (action === "approve") {
    extra["approved_at"] = now;
    if (ctx.userId) extra["approved_by"] = ctx.userId;
    if (ctx.email) extra["approved_email"] = ctx.email;
  }

  const db = getFirebaseFirestore();
  const ref = report._fromRoot
    ? doc(db, "financial_reports", report.id)
    : societyDocRef("financial_reports", report.id, ctx.societyId);
  await updateDoc(ref, extra);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("approvals-changed"));
  }

  const label = reportPeriodLabel(report, ctx.fyMonth ?? 4);
  if (action === "submit") {
    triggerPush({
      eventType: "report_submitted",
      eventId: report.id,
      societyId: ctx.societyId ?? null,
      title: "Financial report submitted",
      body: `${label} report is waiting for President & Secretary review.`,
    });
  } else if (action === "approve" || action === "reject") {
    triggerPush({
      eventType: "report_decided",
      eventId: report.id,
      societyId: ctx.societyId ?? null,
      ...(report.prepared_by ? { recipientId: report.prepared_by } : {}),
      title: action === "approve" ? "Financial report approved" : "Financial report rejected",
      body:
        action === "approve"
          ? `${label} financial report was approved.`
          : `${label} financial report was rejected. Please review and resubmit.`,
    });
  } else if (action === "review" && canDecideModule(ctx.role, "complaints")) {
    // No extra push needed on review unless desired; approvals-changed updates open tabs.
  }
  void getDoc;
}
