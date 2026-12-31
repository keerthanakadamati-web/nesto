import { collection, doc, getCountFromServer, getDoc, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";
import { type MaintenanceBill, type MaintenanceRate } from "@/lib/billing-config";
import { loadBillingConfiguration } from "@/lib/configuration";
import { loadSocietyFinancialReports, loadSocietyHasSecretary, reportNeedsUserAction } from "@/lib/financial-reports";
import { fyStartOf } from "@/lib/format";
import { loadFund } from "@/lib/fund";
import { evaluateHouseTaxReminder, normalizePaidCycles } from "@/lib/house-tax";
import { maintenanceStatement, type BillingFlat, type BillingPayment } from "@/lib/maintenance";
import { canDecideModule, canDecidePayment, canConfirmPayments, isCommittee, type Role } from "@/lib/permissions";
import { loadUserMemberFlats } from "@/lib/flat-membership";
import { loadTreasurerUserIds } from "@/lib/session";
import { loadSocietyDocs } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";

export type UserFlatBillInput = BillingFlat & {
  flat_number: string;
  society_id?: string | null;
};

export type UserDuesSummary = {
  hasFlat: boolean;
  flatCount: number;
  primaryFlatNumber: string | null;
  flatNumbers: string[];
  totalOutstanding: number;
  totalCredit: number;
  dueDate: string | null;
  status: "due" | "paid";
};

export type PendingProposalInput = {
  status?: unknown;
  society_id?: unknown;
  module?: unknown;
  submitted_by?: unknown;
};

export type AdminPlatformSummary = {
  societiesCount: number;
  openSupportCount: number;
  licenseExpiresOn: string | null;
  licenseDaysLeft: number | null;
};

export type MobileHomeSummary = UserDuesSummary & {
  month: string;
  societyFundBalance: number | null;
  pendingApprovals: number;
  pendingRegistrations: number;
  pendingComplaints: number;
  houseTaxDueCount: number;
  adminPlatform?: AdminPlatformSummary | null;
};

/** Aggregates current maintenance dues and advance credits across the signed-in user's flats. */
export function summarizeUserFlatsDue(
  flats: UserFlatBillInput[],
  payments: BillingPayment[],
  month: string,
  rates: MaintenanceRate[] = [],
  bills: MaintenanceBill[] = [],
): UserDuesSummary {
  if (!flats.length) {
    return {
      hasFlat: false,
      flatCount: 0,
      primaryFlatNumber: null,
      flatNumbers: [],
      totalOutstanding: 0,
      totalCredit: 0,
      dueDate: null,
      status: "paid",
    };
  }

  const sorted = [...flats].sort((a, b) =>
    a.flat_number.localeCompare(b.flat_number, undefined, { numeric: true }),
  );
  let totalOutstanding = 0;
  let totalCredit = 0;
  let dueDateWithDebt: string | null = null;
  let fallbackDueDate: string | null = null;

  for (const flat of sorted) {
    const st = maintenanceStatement(flat, payments, month, rates, bills);
    totalOutstanding += st.outstanding;
    totalCredit += st.credit;
    if (!fallbackDueDate) fallbackDueDate = st.dueDate;
    if (st.outstanding > 0 && (!dueDateWithDebt || st.dueDate < dueDateWithDebt)) {
      dueDateWithDebt = st.dueDate;
    }
  }

  return {
    hasFlat: true,
    flatCount: sorted.length,
    primaryFlatNumber: sorted[0]?.flat_number ?? null,
    flatNumbers: Array.from(new Set(sorted.map((f) => f.flat_number.trim()).filter(Boolean))),
    totalOutstanding,
    totalCredit,
    dueDate: dueDateWithDebt ?? fallbackDueDate,
    status: totalOutstanding > 0 ? "due" : "paid",
  };
}

/** Formats the flat badge inside the home due-balance strip, listing multiple flat numbers visibly. */
export function formatFlatStripBadge(
  primaryFlatNumber: string | null,
  flatCount: number,
  flatNumbers: readonly string[] = [],
): string {
  const clean = flatNumbers.map((n) => n.trim()).filter(Boolean);
  if (clean.length > 0) {
    if (clean.length <= 4) return clean.join(", ");
    return `${clean.slice(0, 4).join(", ")} +${clean.length - 4}`;
  }
  if (!primaryFlatNumber) return "—";
  return flatCount > 1 ? `${primaryFlatNumber}+${flatCount - 1}` : primaryFlatNumber;
}

/** Counts pending proposals visible or actionable for the current committee role. */
export function countPendingProposalsForRole(
  proposals: PendingProposalInput[],
  role: Role,
  userId: string | null,
  societyId: string | null,
): number {
  if (!societyId || !isCommittee(role)) return 0;
  return proposals.filter((data) => {
    if (data.status !== "pending") return false;
    if (!belongsToSociety(data.society_id, societyId)) return false;
    const mod = String(data.module ?? "");
    const submittedBy = String(data.submitted_by ?? "");
    if (role === "secretary") return Boolean(userId) && submittedBy === userId;
    if (role === "admin") return canDecideModule("admin", mod);
    return canDecideModule(role, mod) && submittedBy !== userId;
  }).length;
}

/** Loads real-time due-balance and society context figures for the mobile home header. */
export async function loadMobileHomeSummary(params: {
  userId: string | null;
  role: Role;
  societyId: string | null;
  isTenantView: boolean;
  tenantFlatId?: string | null;
}): Promise<MobileHomeSummary> {
  const today = societyDate();
  const month = today.slice(0, 7);
  const { userId, role, societyId, isTenantView, tenantFlatId } = params;

  if (!userId) {
    return {
      hasFlat: false,
      flatCount: 0,
      primaryFlatNumber: null,
      flatNumbers: [],
      totalOutstanding: 0,
      totalCredit: 0,
      dueDate: null,
      status: "paid",
      month,
      societyFundBalance: null,
      pendingApprovals: 0,
      pendingRegistrations: 0,
      pendingComplaints: 0,
      houseTaxDueCount: 0,
      adminPlatform: null,
    };
  }

  const db = getFirebaseFirestore();
  const { ownerDocs, tenantDocs } = await loadUserMemberFlats(userId, societyId);
  const baseDocs = isTenantView && tenantDocs.length > 0 ? tenantDocs : ownerDocs.length > 0 ? ownerDocs : tenantDocs;
  let flatsDocs = baseDocs;
  if (isTenantView) {
    const rentedDocs = [...baseDocs]
      .filter((d) => String(d.data()["occupancy"] ?? "") === "rented")
      .sort((a, b) => String(a.data()["flat_number"] ?? "").localeCompare(String(b.data()["flat_number"] ?? ""), undefined, { numeric: true }));
    const chosenDoc =
      (tenantFlatId ? baseDocs.find((d) => d.id === tenantFlatId) : undefined) ??
      rentedDocs.find((d) => d.data()["tenant_mode_default"] === true) ??
      rentedDocs[0] ??
      baseDocs[0];
    flatsDocs = chosenDoc ? [chosenDoc] : [];
  }

  const userFlats: UserFlatBillInput[] = flatsDocs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      flat_number: String(data["flat_number"] ?? ""),
      billing_start: String(data["billing_start"] ?? "2025-01"),
      society_id: typeof data["society_id"] === "string" && data["society_id"].trim() ? data["society_id"].trim() : null,
    };
  });

  const flatSocietyId = userFlats[0]?.society_id ?? null;
  const effectiveSocId = flatSocietyId ?? societyId ?? null;
  const showCommitteeStats = isCommittee(role) && !isTenantView && Boolean(societyId);
  const checkReports = showCommitteeStats && (role === "president" || role === "secretary");
  const checkPaymentsQueue =
    showCommitteeStats && (canConfirmPayments(role) || role === "president");
  const checkComplaintNotifs = !isTenantView && role !== "treasurer";
  const checkAdminStats = role === "admin" && !isTenantView;
  const queryPaySocId = effectiveSocId ?? (checkPaymentsQueue ? societyId : null);

  const [
    paymentsDocs,
    config,
    fundSummary,
    proposalSnap,
    reportList,
    hasSecretary,
    regSnap,
    complaintDocs,
    complaintNotifSnap,
    adminSocCount,
    adminTicketCount,
    adminLicenseSnap,
    societyFlatDocs,
    treasurerIds,
  ] = await Promise.all([
    queryPaySocId
      ? loadSocietyDocs("payments", queryPaySocId).catch(() => [])
      : Promise.resolve([]),
    userFlats.length > 0 && effectiveSocId
      ? loadBillingConfiguration(effectiveSocId).catch(() => ({ rates: [], bills: [] }))
      : Promise.resolve({ rates: [], bills: [] }),
    showCommitteeStats && societyId
      ? loadFund(fyStartOf(new Date(), 4), 4, today, societyId).catch(() => null)
      : Promise.resolve(null),
    showCommitteeStats && societyId
      ? getDocs(query(collection(db, "change_proposals"), where("society_id", "==", societyId))).catch(() => null)
      : Promise.resolve(null),
    checkReports && societyId ? loadSocietyFinancialReports(societyId).catch(() => []) : Promise.resolve([]),
    checkReports && societyId ? loadSocietyHasSecretary(societyId).catch(() => false) : Promise.resolve(false),
    showCommitteeStats && (role === "president" || role === "secretary") && societyId
      ? getDocs(query(collection(db, "flat_registrations"), where("society_id", "==", societyId))).catch(() => null)
      : Promise.resolve(null),
    checkReports && societyId ? loadSocietyDocs("complaints", societyId).catch(() => []) : Promise.resolve([]),
    checkComplaintNotifs
      ? getDocs(query(collection(db, "complaint_notifications"), where("user_id", "==", userId))).catch(() => null)
      : Promise.resolve(null),
    checkAdminStats ? getCountFromServer(collection(db, "societies")).catch(() => null) : Promise.resolve(null),
    checkAdminStats
      ? getCountFromServer(query(collection(db, "support_tickets"), where("status", "==", "open"))).catch(() => null)
      : Promise.resolve(null),
    checkAdminStats ? getDoc(doc(db, "society_license", "current")).catch(() => null) : Promise.resolve(null),
    checkPaymentsQueue && societyId
      ? loadSocietyDocs("flats", societyId).catch(() => [])
      : Promise.resolve([]),
    checkPaymentsQueue && societyId ? loadTreasurerUserIds(societyId).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
  ]);

  const myFlatIds = new Set(userFlats.map((f) => f.id));
  const payments: BillingPayment[] = paymentsDocs
    .map((d) => d.data() as Record<string, unknown>)
    .filter((p) => myFlatIds.has(String(p["flat_id"] ?? "")))
    .map((p) => ({
      flat_id: String(p["flat_id"] ?? ""),
      amount: Number(p["amount"] ?? 0),
      paid_on: String(p["paid_on"] ?? ""),
      status: String(p["status"] ?? "pending"),
    }));

  const dueSummary = summarizeUserFlatsDue(userFlats, payments, month, config.rates, config.bills);
  const proposalCount = showCommitteeStats && proposalSnap
    ? countPendingProposalsForRole(
        proposalSnap.docs.map((d) => d.data() as PendingProposalInput),
        role,
        userId,
        societyId,
      )
    : 0;
  const reportCount = checkReports
    ? reportList.filter((r) => reportNeedsUserAction(r, role, userId, hasSecretary)).length
    : 0;
  const regCount = regSnap
    ? regSnap.docs.filter(
        (d) => d.data()["status"] === "pending" && belongsToSociety(d.data()["society_id"], societyId),
      ).length
    : 0;
  let pendingPaymentsCount = 0;
  if (checkPaymentsQueue && societyId) {
    const flatOwners = new Map<string, string | null>();
    const flatTenants = new Map<string, string | null>();
    for (const fd of societyFlatDocs) {
      const fdata = fd.data();
      flatOwners.set(fd.id, typeof fdata["resident_user_id"] === "string" ? fdata["resident_user_id"] : null);
      flatTenants.set(fd.id, typeof fdata["tenant_user_id"] === "string" ? fdata["tenant_user_id"] : null);
    }
    for (const pd of paymentsDocs) {
      const pdata = pd.data();
      if (pdata["status"] !== "pending") continue;
      if (!belongsToSociety(pdata["society_id"], societyId)) continue;
      const flatId = String(pdata["flat_id"] ?? "");
      if (
        canDecidePayment(
          role,
          {
            recorded_by: typeof pdata["recorded_by"] === "string" ? pdata["recorded_by"] : null,
            flat_owner_user_id: flatOwners.get(flatId) ?? null,
            flat_tenant_user_id: flatTenants.get(flatId) ?? null,
            requires_president_approval: pdata["requires_president_approval"] === true,
          },
          userId,
          treasurerIds,
        )
      ) {
        pendingPaymentsCount += 1;
      }
    }
  }
  const openComplaints = complaintDocs.filter((d) => {
    const data = d.data();
    return data["status"] === "Submitted" || Boolean(data["reopen_requested"]);
  }).length;
  const unreadComplaintNotifs = (complaintNotifSnap?.docs ?? []).filter((d) => !d.data()["read_at"]).length;

  let houseTaxDueCount = 0;
  if (!isTenantView) {
    for (const d of flatsDocs) {
      const fd = d.data();
      const ht = evaluateHouseTaxReminder(
        {
          id: d.id,
          flat_number: String(fd["flat_number"] ?? ""),
          house_tax_number: typeof fd["house_tax_number"] === "string" ? fd["house_tax_number"] : null,
          house_tax_cycle: typeof fd["house_tax_cycle"] === "string" ? fd["house_tax_cycle"] : null,
          house_tax_amount: typeof fd["house_tax_amount"] === "number" ? fd["house_tax_amount"] : null,
          house_tax_due_date: typeof fd["house_tax_due_date"] === "string" ? fd["house_tax_due_date"] : null,
          house_tax_remind_days: typeof fd["house_tax_remind_days"] === "number" ? fd["house_tax_remind_days"] : null,
          house_tax_paid_cycles: normalizePaidCycles(fd["house_tax_paid_cycles"]),
        },
        today,
      );
      if (ht.shouldRemind) houseTaxDueCount += 1;
    }
  }

  let adminPlatform: AdminPlatformSummary | null = null;
  if (checkAdminStats) {
    const expRaw = adminLicenseSnap?.exists() ? adminLicenseSnap.data()["expires_on"] : null;
    const licenseExpiresOn = typeof expRaw === "string" && expRaw ? expRaw : null;
    const licenseDaysLeft = licenseExpiresOn
      ? Math.ceil((new Date(licenseExpiresOn).getTime() - Date.now()) / 86400000)
      : null;
    adminPlatform = {
      societiesCount: adminSocCount ? adminSocCount.data().count : 0,
      openSupportCount: adminTicketCount ? adminTicketCount.data().count : 0,
      licenseExpiresOn,
      licenseDaysLeft,
    };
  }

  return {
    ...dueSummary,
    month,
    societyFundBalance: fundSummary ? fundSummary.balance : null,
    pendingApprovals: pendingPaymentsCount + proposalCount + reportCount + regCount,
    pendingRegistrations: regCount,
    pendingComplaints: Math.max(openComplaints, unreadComplaintNotifs),
    houseTaxDueCount,
    adminPlatform,
  };
}
