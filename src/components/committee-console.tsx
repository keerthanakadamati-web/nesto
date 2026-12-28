import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { DashboardReports } from "@/components/dashboard-reports";
import { CommitteeBoard } from "@/components/committee-board";
import { PageLoader } from "@/components/page-loader";
import { BarChart3, BellRing, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileSpreadsheet, Landmark, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ClayButton,
  Eyebrow,
  Field,
  Modal,
  Notice,
  PageHero,
  Panel,
  PrimaryButton,
  QuietButton,
  StatusPill,
} from "@/components/app-ui";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { addDoc, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import {
  currentMonthLabel,
  formatSocietyName,
  fyLabel,
  fyStartOf,
  monthName,
  rupees,
  shortDate,
} from "@/lib/format";
import {
  fetchMonthCommitteeReminders,
  sendMaintenanceReminderMessage,
  type ResidentMessage,
} from "@/lib/resident-messages";
import { type FundSummary, loadFund } from "@/lib/fund";
import { downloadReceipt } from "@/lib/receipt";
import { createResidentLogin } from "@/lib/residents.functions";
import { fetchUserRole, loadTreasurerUserIds, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { canConfirmPayments, canDecidePayment, canSubmitChanges, isCommittee, roleLabel } from "@/lib/permissions";
import { normalizeFlatKey, parseMembersCount } from "@/lib/flat-registration";
import { saveAdministrativeChange } from "@/lib/approval";
import { loadBillingConfiguration, loadSocietySettings, saveSocietySettings } from "@/lib/configuration";
import { loadSocietyDocs } from "@/lib/society-db";
import { flatMonthCollectionBreakdown, maintenanceStatement } from "@/lib/maintenance";
import { rateForMonth, type MaintenanceRate, type MaintenanceBill } from "@/lib/billing-config";
import { clampAccountingMonth, expenseAccountingMonth, MIN_ACCOUNTING_MONTH, periodCutoff, societyDate } from "@/lib/accounting-date";
import { submitPayment } from "@/lib/payment-submission";
import { triggerPush } from "@/lib/push-client";
import { PaymentProofModal, type PaymentProofTarget } from "@/components/payment-proof-modal";

export type Account = {
  id: string;
  flat_number: string;
  resident_name: string;
  mobile: string;
  resident_user_id: string | null;
  tenant_user_id?: string | null;
  billing_start: string;
  outstanding: number;
  previous?: number;
  current_month_amount: number;
  currentOutstanding?: number;
  status: string;
  occupancy?: string;
  tenant_name?: string | null;
  tenant_phone?: string | null;
  tenant_email?: string | null;
  members_count?: number | null;
};

export type Payment = {
  id: string;
  flat_id: string;
  amount: number;
  method: string;
  status: string;
  paid_on: string;
  month_covered: string;
  reference: string | null;
  notes: string | null;
  receipt_no: string;
  recorded_by?: string | null;
  requires_president_approval?: boolean;
};

export function CommitteeConsole({ view }: { view: "overview" | "flats" | "owners" | "tenants" | "maintenance" | "payments" | "settings" }) {
  const navigate = useNavigate();
  const { role, loading: roleLoading, name, userId, societyName } = useSessionRole();
  const writable = canSubmitChanges(role);
  const [changeMessage, setChangeMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [activeSocietyId, setActiveSocietyId] = useState<string | null>(null);
  const [maxFlats, setMaxFlats] = useState<number>(15);
  const [reminders, setReminders] = useState<ResidentMessage[]>([]);
  const [notifying, setNotifying] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const loadVersion = useRef(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [pending, setPending] = useState<Payment[]>([]);
  const [treasurerIds, setTreasurerIds] = useState<Set<string>>(() => new Set());
  const [settings, setSettings] = useState<{ upi_id: string; payee_name: string }>({
    upi_id: "",
    payee_name: "",
  });
  const [addOpen, setAddOpen] = useState(false);
  const [cashFor, setCashFor] = useState<Account | null>(null);
  const [editFlat, setEditFlat] = useState<Account | null>(null);
  const [loginFor, setLoginFor] = useState<Account | null>(null);
  const [historyFor, setHistoryFor] = useState<Account | null>(null);
  const [proofTarget, setProofTarget] = useState<PaymentProofTarget | null>(null);

  const [collected, setCollected] = useState(0);
  const [spent, setSpent] = useState(0);
  const [trend, setTrend] = useState<{ label: string; collected: number; expenses: number }[]>([]);
  const [annual, setAnnual] = useState(false);
  const [openOverviewSections, setOpenOverviewSections] = useState<{
    unpaid: boolean;
    prevCleared: boolean;
    trend: boolean;
    reports: boolean;
    board: boolean;
  }>({
    unpaid: true,
    prevCleared: false,
    trend: false,
    reports: false,
    board: false,
  });
  const toggleOverviewSection = (key: "unpaid" | "prevCleared" | "trend" | "reports" | "board") =>
    setOpenOverviewSections((prev) => ({ ...prev, [key]: !prev[key] }));
  const shownTrend = annual ? trend : trend.slice(-6);
  const [rates, setRates] = useState<MaintenanceRate[]>([]);
  const [bills, setBills] = useState<MaintenanceBill[]>([]);
  const [fund, setFund] = useState<FundSummary | null>(null);
  const [paysAll, setPaysAll] = useState<{ flat_id: string; amount: number; paid_on: string }[]>(
    [],
  );
  const [ym, setYm] = useState(() => {
    return clampAccountingMonth(societyDate().slice(0, 7));
  });

  const load = useCallback(async (month: string) => {
    const version = ++loadVersion.current;
    setLoadError("");
    try {
    const cutoff = periodCutoff(month);
    const [y, m] = month.split("-").map(Number);
    const start = `${month}-01`;
    const nx = new Date(y ?? 2026, m ?? 1, 1);
    const next = `${nx.getFullYear()}-${String(nx.getMonth() + 1).padStart(2, "0")}-01`;
    const trendStartD = new Date(y ?? 2026, (m ?? 1) - 6, 1);
    const trendStart = `${trendStartD.getFullYear()}-${String(trendStartD.getMonth() + 1).padStart(2, "0")}-01`;
    const db = getFirebaseFirestore();
    const user = await getFirebaseUser();
    const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
    const [flatDocs, paymentDocs, loadedSettings, expenseDocs, config, loadedTreasurerIds] = await Promise.all([
      loadSocietyDocs("flats", societyId, { fromServer: true }),
      loadSocietyDocs("payments", societyId, { fromServer: true }),
      loadSocietySettings(societyId),
      loadSocietyDocs("expenses", societyId),
      loadBillingConfiguration(societyId),
      loadTreasurerUserIds(societyId),
    ]);
    const fyMonth = rateForMonth(config.rates, month).fy_start_month;
    const loadedFund = await loadFund(fyStartOf(new Date(y ?? 2026, (m ?? 1) - 1, 1), fyMonth), fyMonth, cutoff, societyId);
    if (version !== loadVersion.current) return;
    setRates(config.rates); setBills(config.bills); setFund(loadedFund); setTreasurerIds(loadedTreasurerIds);

    const allPayments: Payment[] = paymentDocs
      .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        flat_id: String(data["flat_id"] ?? ""),
        amount: Number(data["amount"] ?? 0),
        method: String(data["method"] ?? "upi"),
        status: String(data["status"] ?? "pending"),
        paid_on: String(data["paid_on"] ?? ""),
        month_covered: String(data["month_covered"] ?? ""),
        reference: typeof data["reference"] === "string" ? data["reference"] : null,
        notes: typeof data["notes"] === "string" ? data["notes"] : null,
        receipt_no: String(data["receipt_no"] ?? ""),
        recorded_by: typeof data["recorded_by"] === "string" ? data["recorded_by"] : null,
        requires_president_approval: data["requires_president_approval"] === true,
      };
    });
    const pend = allPayments.filter((p) => p.status === "pending");
    const pays = allPayments.filter((p) => p.status === "confirmed");
    const exps = expenseDocs
      .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => {
      const data = d.data();
      return {
        amount: Number(data["amount"] ?? 0),
        expense_month: typeof data["expense_month"] === "string" ? data["expense_month"] : null,
        expense_date: String(data["expense_date"] ?? ""),
      };
    });

    const accs: Account[] = flatDocs
      .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
      .map((d) => {
        const data = d.data();
        const flatBase = {
          id: d.id,
          flat_number: String(data["flat_number"] ?? ""),
          resident_name: String(data["resident_name"] ?? ""),
          mobile: role === "treasurer" ? "" : String(data["mobile"] ?? ""),
          resident_user_id: typeof data["resident_user_id"] === "string" ? data["resident_user_id"] : null,
          tenant_user_id: typeof data["tenant_user_id"] === "string" ? data["tenant_user_id"] : null,
          billing_start: String(data["billing_start"] ?? "2025-01"),
          occupancy: typeof data["occupancy"] === "string" ? data["occupancy"] : "owner",
          tenant_name: typeof data["tenant_name"] === "string" ? data["tenant_name"] : null,
          tenant_phone: typeof data["tenant_phone"] === "string" ? data["tenant_phone"] : null,
          tenant_email: typeof data["tenant_email"] === "string" ? data["tenant_email"] : null,
        };
        const st = maintenanceStatement(flatBase, allPayments, month, config.rates, config.bills);
        return {
          ...flatBase,
          outstanding: st.outstanding,
          current_month_amount: st.billed,
          status: st.status,
        };
      })
      .sort((a, b) => a.flat_number.localeCompare(b.flat_number));

    const buckets: { label: string; collected: number; expenses: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(y ?? 2026, (m ?? 1) - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (key < MIN_ACCOUNTING_MONTH) continue;
      const bStart = `${key}-01`;
      const bNextD = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      const bEnd = `${bNextD.getFullYear()}-${String(bNextD.getMonth() + 1).padStart(2, "0")}-01`;
      buckets.push({
        label: (monthName(key).split(" ")[0] ?? key).slice(0, 3),
        collected: pays
          .filter((p) => p.paid_on >= bStart && p.paid_on < bEnd && p.paid_on <= cutoff)
          .reduce((t, p) => t + Number(p.amount), 0),
        expenses: exps
          .filter((e) => expenseAccountingMonth(e) === key && key <= cutoff.slice(0, 7))
          .reduce((t, e) => t + Number(e.amount), 0),
      });
    }
    setTrend(buckets);
    setAccounts(accs);
    setPending(pend);
    setActiveSocietyId(societyId);
    const socSnap = await getDoc(doc(db, "societies", societyId ?? "s1")).catch(() => null);
    const rawLimit = socSnap?.exists() ? Number(socSnap.data()["total_flats"] ?? 0) : 0;
    setMaxFlats(rawLimit > 0 ? rawLimit : 15);
    const monthReminders = await fetchMonthCommitteeReminders(month, societyId).catch(() => []);
    if (version !== loadVersion.current) return;
    setReminders(monthReminders);
    if (loadedSettings) {
      setSettings({
        upi_id: String(loadedSettings["upi_id"] ?? ""),
        payee_name: String(loadedSettings["payee_name"] ?? ""),
      });
    }
    setPaysAll(pays);
    setCollected(
      pays
        .filter((p) => p.paid_on >= start && p.paid_on < next && p.paid_on <= cutoff)
        .reduce((t, p) => t + Number(p.amount), 0),
    );
    setSpent(exps.filter((e) => expenseAccountingMonth(e) === month && month <= cutoff.slice(0, 7)).reduce((t, e) => t + Number(e.amount), 0));
    } catch {
      if (version === loadVersion.current) setLoadError("Could not load accounting records. Please try again.");
    }
  }, [role]);

  useEffect(() => {
    let active = true;
    async function guard() {
      if (roleLoading) return;
      const allowed = isCommittee(role);
      if (!active) return;
      if (!allowed) {
        navigate({ to: "/my-flat", replace: true });
        return;
      }
      await load(ym);
      if (active) setReady(true);
    }
    guard();
    return () => {
      active = false;
      loadVersion.current++;
    };
  }, [load, navigate, ym, view, roleLoading]);

  if (loadError) return <main className="p-10"><Notice tone="error">{loadError}</Notice><QuietButton onClick={() => load(ym)}>Retry</QuietButton></main>;
  if (!ready) {
    return <PageLoader title={`Loading ${societyName ?? "your apartment"}…`} subtitle="Preparing accounts & committee summary" />;
  }

  const [selY, selM] = ym.split("-").map(Number);
  const fyMonth = rateForMonth(rates, ym).fy_start_month;
  const confirmedPays = paysAll.map((p) => ({ ...p, status: "confirmed" }));
  // Same issued charges and approved rates as the account views, at the selected month.
  const monthAccounts = accounts.map((a) => {
    const statement = maintenanceStatement(a, confirmedPays, ym, rates, bills);
    const breakdown = flatMonthCollectionBreakdown(a, confirmedPays, ym, rates, bills);
    return { ...a, ...statement, ...breakdown, current_month_amount: statement.billed };
  });
  const totalFlats = monthAccounts.length;
  const paidCount = monthAccounts.filter((a) => a.billed > 0 && a.currentOutstanding === 0).length;
  const pendingCount = monthAccounts.filter((a) => a.outstanding > 0).length;
  const monthOutstanding = monthAccounts.reduce(
    (sum, a) => sum + a.currentOutstanding,
    0,
  );
  const totalOutstanding = monthAccounts.reduce((sum, a) => sum + Number(a.outstanding), 0);
  const collectedForCurrent = monthAccounts.reduce((sum, a) => sum + a.paidForCurrent, 0);
  const collectedForPrevDues = monthAccounts.reduce((sum, a) => sum + a.clearedPrevious, 0);
  const collectedAdvance = Math.max(0, collected - collectedForCurrent - collectedForPrevDues);
  const prevClearedAccounts = monthAccounts.filter((a) => a.clearedPrevious > 0);
  const monthShort = monthName(ym).split(" ")[0] ?? ym;
  const canViewPrevClearedList = isCommittee(role);

  const maxYm = clampAccountingMonth(societyDate().slice(0, 7));
  function shiftMonth(delta: number) {
    const d = new Date(selY ?? 2026, (selM ?? 1) - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    setYm(clampAccountingMonth(next, maxYm));
  }

  const displaySocietyName = formatSocietyName(societyName);
  const unpaidAccounts = monthAccounts.filter((a) => a.outstanding > 0);
  const priorArrears = Math.max(0, totalOutstanding - monthOutstanding);
  const corpusNet = fund ? fund.balance - fund.opening : 0;
  const totalAdvanceCredit = monthAccounts.reduce((sum, a) => sum + a.credit, 0);
  const collectionPct = totalFlats > 0 ? Math.min(100, Math.round((paidCount / totalFlats) * 100)) : 0;

  const visiblePending = pending.filter((p) => {
    const flat = accounts.find((a) => a.id === p.flat_id);
    const target = {
      recorded_by: p.recorded_by,
      flat_owner_user_id: flat?.resident_user_id,
      flat_tenant_user_id: flat?.tenant_user_id,
      requires_president_approval: p.requires_president_approval,
    };
    if (canDecidePayment(role, target, userId, treasurerIds)) return true;
    return Boolean(
      canConfirmPayments(role) &&
        userId &&
        (p.recorded_by === userId || flat?.resident_user_id === userId || flat?.tenant_user_id === userId),
    );
  });

  const paymentsToConfirmContent = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="font-display text-xl font-semibold tracking-tight">
          Payments to confirm
        </p>
        <span
          className={`inline-block rounded-md px-2.5 py-1 text-xs font-semibold ${
            visiblePending.length > 0 ? "bg-clay text-clay-deep" : "bg-sage text-sage-deep"
          }`}
        >
          {visiblePending.length} waiting
        </span>
      </div>
      {visiblePending.length > 0 ? (
        <ul className="mt-4 divide-y divide-border">
          {visiblePending.map((p) => {
            const flat = accounts.find((a) => a.id === p.flat_id);
            const canDecide = canDecidePayment(
              role,
              {
                recorded_by: p.recorded_by,
                flat_owner_user_id: flat?.resident_user_id,
                flat_tenant_user_id: flat?.tenant_user_id,
                requires_president_approval: p.requires_president_approval,
              },
              userId,
              treasurerIds,
            );
            return (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="font-semibold">
                    {flat
                      ? flat.resident_name
                        ? `${flat.flat_number} · ${flat.resident_name}`
                        : `Flat ${flat.flat_number}`
                      : "Flat"}{" "}
                    · {rupees(p.amount)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {p.method === "upi" ? "UPI" : "Cash"} · Reference {p.reference || "—"} · {shortDate(p.paid_on)}
                  </p>
                  {canConfirmPayments(role) && !canDecide ? (
                    <p className="mt-1 text-xs font-medium text-clay-deep">
                      Own flat payment — President must confirm
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.method === "upi" && (
                    <QuietButton
                      onClick={() =>
                        setProofTarget({
                          paymentId: p.id,
                          flatId: p.flat_id,
                          paidOn: p.paid_on,
                          ...(flat?.flat_number ? { flatNumber: flat.flat_number } : {}),
                          amount: p.amount,
                          reference: p.reference,
                        })
                      }
                    >
                      View proof
                    </QuietButton>
                  )}
                  <PrimaryButton
                    disabled={!canDecide || confirmingId !== null}
                    className="px-4 py-2.5 text-sm"
                    onClick={async () => {
                      setConfirmingId(p.id);
                      setActionError("");
                      setChangeMessage("");
                      try {
                        await updateDoc(doc(getFirebaseFirestore(), "payments", p.id), {
                          status: "confirmed",
                          updated_at: new Date().toISOString(),
                        });
                        triggerPush({ eventType: "payment_decided", eventId: p.id });
                        window.dispatchEvent(new Event("approvals-changed"));
                        setChangeMessage("Payment confirmed.");
                        await load(ym);
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : "Could not confirm this payment.");
                      } finally {
                        setConfirmingId(null);
                      }
                    }}
                  >
                    {confirmingId === p.id ? "Saving…" : "Confirm"}
                  </PrimaryButton>
                  <QuietButton
                    disabled={!canDecide || confirmingId !== null}
                    onClick={async () => {
                      setConfirmingId(p.id);
                      setActionError("");
                      setChangeMessage("");
                      try {
                        await updateDoc(doc(getFirebaseFirestore(), "payments", p.id), {
                          status: "rejected",
                          updated_at: new Date().toISOString(),
                        });
                        triggerPush({ eventType: "payment_decided", eventId: p.id });
                        window.dispatchEvent(new Event("approvals-changed"));
                        setChangeMessage("Payment marked not received.");
                        await load(ym);
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : "Could not update this payment.");
                      } finally {
                        setConfirmingId(null);
                      }
                    }}
                  >
                    Not received
                  </QuietButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 rounded-xl bg-muted px-4 py-5 text-center text-sm text-muted-foreground">
          All caught up — no payments waiting for confirmation.
        </p>
      )}
    </>
  );

  return (
    <main className={`min-h-screen ${view === "overview" ? "bg-[#f1f5f9] px-3 py-4 md:bg-transparent md:px-10 md:py-8" : "px-4 py-8 md:px-10"}`}>
      <div className="mx-auto max-w-6xl">
        {view !== "overview" ? (
          <PageHero
            eyebrow={role === "admin" ? <><a href="/dashboard" className="mr-2 underline">← Admin home</a> · {view}</> : view}
            title={displaySocietyName.toUpperCase()}
            subtitle={!roleLoading ? `Welcome, ${name ?? "Name not set"} · ${roleLabel(role)}` : undefined}
            className="mb-5"
          />
        ) : null}
        {actionError ? <Notice tone="error">{actionError}</Notice> : null}
        {changeMessage ? <Notice tone="ok">{changeMessage}</Notice> : null}

        {view === "overview" ? <section className="space-y-3.5 md:space-y-5">
          {/* PhonePe Compact Navy Dashboard Header */}
          <div className="rounded-3xl bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] p-4 text-white shadow-md sm:p-5">
            {role === "admin" ? (
              <a href="/dashboard" className="mb-2 inline-block text-xs font-semibold text-sky-200 underline">
                ← Back to Admin home
              </a>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
                  {displaySocietyName} · {fyLabel(fyStartOf(new Date(selY ?? 2026, (selM ?? 1) - 1, 1), fyMonth))}
                </p>
                <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-2xl">
                  Monthly Summary
                </h1>
                {!roleLoading && (
                  <p className="mt-0.5 text-xs text-sky-100/85">
                    {name ?? "Committee"} · {roleLabel(role)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-1 backdrop-blur-sm">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={ym <= MIN_ACCOUNTING_MONTH}
                  onClick={() => shiftMonth(-1)}
                  className="flex size-8 items-center justify-center rounded-full text-white transition hover:bg-white/15 disabled:opacity-40"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <input
                  type="month"
                  aria-label="Select month and year"
                  value={ym}
                  min={MIN_ACCOUNTING_MONTH}
                  max={maxYm}
                  onChange={(e) => {
                    if (e.target.value) setYm(clampAccountingMonth(e.target.value, maxYm));
                  }}
                  className="bg-transparent px-1.5 py-1 text-xs font-bold text-white outline-none [color-scheme:dark] sm:text-sm"
                />
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={ym >= maxYm}
                  onClick={() => shiftMonth(1)}
                  className="flex size-8 items-center justify-center rounded-full text-white transition hover:bg-white/15 disabled:opacity-40"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Pulse Donut Ring Summary Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
              <div className="flex items-center gap-4">
                <div
                  className="flex size-24 shrink-0 items-center justify-center rounded-full shadow-inner"
                  style={{
                    background: `conic-gradient(#10b981 0% ${collectionPct}%, #e2e8f0 ${collectionPct}% 100%)`,
                  }}
                  aria-label={`${collectionPct}% flats paid`}
                >
                  <div className="flex size-[68px] flex-col items-center justify-center rounded-full bg-white text-center shadow-sm">
                    <span className="text-base font-extrabold leading-none text-[#13234a]">
                      {collectionPct}%
                    </span>
                    <span className="mt-1 text-[10px] font-semibold leading-none text-slate-500">
                      {paidCount}/{totalFlats} Paid
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-2 sm:hidden">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500">Collected</span>
                      <strong className="text-emerald-700">{rupees(collected)}</strong>
                    </div>
                    {collected > 0 ? (
                      <p className="text-right text-[10px] text-slate-500">
                        {monthShort} {rupees(collectedForCurrent)}
                        {collectedForPrevDues > 0 ? ` · Prev ${rupees(collectedForPrevDues)}` : ""}
                        {collectedAdvance > 0 ? ` · Adv ${rupees(collectedAdvance)}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500">Pending Due</span>
                      <strong className={totalOutstanding > 0 ? "text-amber-700" : "text-emerald-700"}>
                        {rupees(totalOutstanding)}
                      </strong>
                    </div>
                    {totalOutstanding > 0 ? (
                      <p className="text-right text-[10px] text-slate-500">
                        {monthShort} {rupees(monthOutstanding)}
                        {priorArrears > 0 ? ` · Carried fwd ${rupees(priorArrears)}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500">Month Spent</span>
                    <strong className="text-slate-900">{rupees(spent)}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-xs">
                    <span className="font-medium text-slate-600">Corpus Fund</span>
                    <strong className="font-extrabold text-[#13234a]">{rupees(fund?.balance ?? 0)}</strong>
                  </div>
                </div>
              </div>

              <div className="hidden flex-1 grid-cols-2 gap-3 sm:grid lg:grid-cols-4">
                <div className="rounded-xl bg-emerald-50/70 p-3 ring-1 ring-emerald-100">
                  <p className="text-xs font-medium text-emerald-800">Collected ({monthShort})</p>
                  <p className="mt-1 text-lg font-extrabold text-emerald-900">{rupees(collected)}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-800/80">
                    {monthShort}: {rupees(collectedForCurrent)}
                    {collectedForPrevDues > 0 ? ` · Prev cleared: ${rupees(collectedForPrevDues)}` : ""}
                    {collectedAdvance > 0 ? ` · Adv: ${rupees(collectedAdvance)}` : ""}
                  </p>
                </div>
                <div className={`rounded-xl p-3 ring-1 ${totalOutstanding > 0 ? "bg-amber-50/80 ring-amber-200" : "bg-emerald-50/70 ring-emerald-100"}`}>
                  <p className={`text-xs font-medium ${totalOutstanding > 0 ? "text-amber-900" : "text-emerald-800"}`}>Total Pending Due</p>
                  <p className={`mt-1 text-lg font-extrabold ${totalOutstanding > 0 ? "text-amber-900" : "text-emerald-900"}`}>{rupees(totalOutstanding)}</p>
                  <p className={`mt-0.5 text-[11px] font-medium ${totalOutstanding > 0 ? "text-amber-900/80" : "text-emerald-800/80"}`}>
                    {monthShort}: {rupees(monthOutstanding)}
                    {priorArrears > 0 ? ` · Carried fwd: ${rupees(priorArrears)}` : ""}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
                  <p className="text-xs font-medium text-slate-600">Expenses This Month</p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900">{rupees(spent)}</p>
                </div>
                <div className="rounded-xl bg-sky-50/80 p-3 ring-1 ring-sky-200">
                  <p className="text-xs font-medium text-[#13234a]">Corpus Fund Balance</p>
                  <p className="mt-1 text-lg font-extrabold text-[#13234a]">{rupees(fund?.balance ?? 0)}</p>
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
              <span>As of {shortDate(periodCutoff(ym))}</span>
              <span>·</span>
              <span>{monthShort} due: <strong className="text-slate-700">{rupees(monthOutstanding)}</strong></span>
              <span>·</span>
              <span>Carried forward: <strong className="text-slate-700">{rupees(priorArrears)}</strong></span>
              <span>·</span>
              <span>Prev cleared ({prevClearedAccounts.length}): <strong className="text-emerald-700">{rupees(collectedForPrevDues)}</strong></span>
              <span>·</span>
              <span>Advance credit: <strong className="text-slate-700">{rupees(totalAdvanceCredit)}</strong></span>
              {fund?.openingRecorded ? (
                <>
                  <span>·</span>
                  <span>
                    Net corpus:{" "}
                    <strong className={corpusNet >= 0 ? "text-emerald-700" : "text-amber-700"}>
                      {corpusNet >= 0 ? "+" : "-"}{rupees(Math.abs(corpusNet))}
                    </strong>
                  </span>
                </>
              ) : null}
            </div>
          </div>

          {/* Accordion 1: Pending Maintenance */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 px-4 py-3.5">
              <button
                type="button"
                aria-expanded={openOverviewSections.unpaid}
                onClick={() => toggleOverviewSection("unpaid")}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                  <BellRing className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#13234a]">
                    Pending Maintenance ({unpaidAccounts.length} {unpaidAccounts.length === 1 ? "Flat" : "Flats"})
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {unpaidAccounts.length > 0
                      ? priorArrears > 0
                        ? `${rupees(totalOutstanding)} total (${rupees(monthOutstanding)} ${monthShort} + ${rupees(priorArrears)} carried forward)`
                        : `${rupees(totalOutstanding)} unpaid · Tap to notify owners`
                      : `All flats paid for ${monthName(ym)}`}
                  </p>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-2">
                {unpaidAccounts.some((a) => Boolean(a.resident_user_id)) ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={notifying !== null}
                    className="h-8 gap-1 rounded-xl bg-[#13234a] px-2.5 text-xs font-bold text-white hover:bg-[#193168]"
                    onClick={async () => {
                      const targets = unpaidAccounts.filter((a) => a.resident_user_id);
                      if (targets.length === 0) return;
                      setNotifying("all");
                      try {
                        let sentCount = 0;
                        for (const a of targets) {
                          if (!a.resident_user_id) continue;
                          await sendMaintenanceReminderMessage({
                            societyId: activeSocietyId,
                            flatId: a.id,
                            flatNumber: a.flat_number,
                            recipientUserId: a.resident_user_id,
                            month: ym,
                            amount: a.outstanding,
                            senderName: name,
                            senderRole: role,
                          });
                          sentCount += 1;
                        }
                        setChangeMessage(`Sent ${sentCount} individual SadanCloud ${sentCount === 1 ? "reminder" : "reminders"}.`);
                        await load(ym);
                      } catch {
                        setChangeMessage("Could not send one or more reminders. Please try again.");
                      } finally {
                        setNotifying(null);
                      }
                    }}
                  >
                    <BellRing className="size-3.5" />
                    {notifying === "all" ? "Notifying…" : "Notify All"}
                  </Button>
                ) : null}
                <button
                  type="button"
                  aria-label={openOverviewSections.unpaid ? "Collapse Pending Maintenance" : "Expand Pending Maintenance"}
                  onClick={() => toggleOverviewSection("unpaid")}
                  className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
                >
                  {openOverviewSections.unpaid ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
              </div>
            </div>

            {openOverviewSections.unpaid ? (
              <div className="border-t border-slate-100 px-4 pb-4 pt-2">
                {unpaidAccounts.length > 0 ? (
                  <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto pr-1">
                    {unpaidAccounts.map((a) => {
                      const lastReminder = reminders.find((r) => r.flat_id === a.id);
                      return (
                        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-xs font-extrabold text-amber-800">
                              {a.flat_number}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate text-sm font-semibold text-slate-800">
                                  {a.resident_name || `Flat ${a.flat_number}`}
                                </p>
                                {lastReminder ? (
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                      lastReminder.read_at
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {lastReminder.read_at ? "Seen" : "Notified"}
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-xs font-semibold text-amber-700">
                                {a.previous > 0
                                  ? `Total Due ${rupees(a.outstanding)} (Carried fwd ${rupees(a.previous)} + ${monthShort} ${rupees(a.currentOutstanding)})`
                                  : `Due ${rupees(a.currentOutstanding)}`}
                              </p>
                            </div>
                          </div>
                          {a.resident_user_id ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={notifying !== null}
                              className="h-8 gap-1 rounded-xl border-sky-200 bg-sky-50/70 px-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                              onClick={async () => {
                                if (!a.resident_user_id) return;
                                setNotifying(a.id);
                                try {
                                  await sendMaintenanceReminderMessage({
                                    societyId: activeSocietyId,
                                    flatId: a.id,
                                    flatNumber: a.flat_number,
                                    recipientUserId: a.resident_user_id,
                                    month: ym,
                                    amount: a.outstanding,
                                    senderName: name,
                                    senderRole: role,
                                  });
                                  setChangeMessage(`Reminder sent to Flat ${a.flat_number} via SadanCloud.`);
                                  await load(ym);
                                } catch {
                                  setChangeMessage("Could not send reminder. Please try again.");
                                } finally {
                                  setNotifying(null);
                                }
                              }}
                            >
                              <BellRing className="size-3.5" />
                              {notifying === a.id ? "Sending…" : lastReminder ? "Notify again" : "Notify"}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">No login</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : totalFlats === 0 ? (
                  <p className="rounded-xl bg-slate-50 px-4 py-4 text-center text-sm text-slate-500">
                    No flats added yet.
                  </p>
                ) : (
                  <p className="rounded-xl bg-emerald-50 px-4 py-4 text-center text-sm font-medium text-emerald-800">
                    All flats are paid for {monthName(ym)}.
                  </p>
                )}

                {reminders.length > 0 ? (
                  <details className="mt-3 border-t border-slate-100 pt-2.5">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-800">
                      Committee messages sent ({reminders.length})
                    </summary>
                    <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-xs text-slate-500">
                      {reminders.map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            Flat {r.flat_number} · {rupees(r.amount)} · by {r.sent_by_name}
                          </span>
                          <span className="shrink-0">
                            {shortDate(r.sent_at)} · {r.read_at ? "Seen" : "Unread"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Accordion 2: Previous Dues Cleared in Selected Month (President / Secretary / Admin) */}
          {canViewPrevClearedList ? (
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
              <button
                type="button"
                aria-expanded={openOverviewSections.prevCleared}
                onClick={() => toggleOverviewSection("prevCleared")}
                className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                    <CheckCircle2 className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#13234a]">
                      Previous Dues Cleared ({prevClearedAccounts.length} {prevClearedAccounts.length === 1 ? "Flat" : "Flats"})
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {prevClearedAccounts.length > 0
                        ? `${rupees(collectedForPrevDues)} received in ${monthShort} toward earlier months · Tap to view`
                        : `No prior arrears cleared during ${monthName(ym)}`}
                    </p>
                  </div>
                </div>
                {openOverviewSections.prevCleared ? (
                  <ChevronUp className="size-4 shrink-0 text-slate-400" />
                ) : (
                  <ChevronDown className="size-4 shrink-0 text-slate-400" />
                )}
              </button>

              {openOverviewSections.prevCleared ? (
                <div className="border-t border-slate-100 px-4 pb-4 pt-2">
                  {prevClearedAccounts.length > 0 ? (
                    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto pr-1">
                      {prevClearedAccounts.map((a) => {
                        const prevClearedFully = a.previousRemaining === 0;
                        const allCleared = prevClearedFully && a.currentRemaining === 0;
                        return (
                          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-xs font-extrabold text-emerald-800">
                                {a.flat_number}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="truncate text-sm font-semibold text-slate-800">
                                    {a.resident_name || `Flat ${a.flat_number}`}
                                  </p>
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                      allCleared
                                        ? "bg-emerald-50 text-emerald-700"
                                        : prevClearedFully
                                          ? "bg-sky-50 text-sky-700"
                                          : "bg-amber-50 text-amber-800"
                                    }`}
                                  >
                                    {allCleared ? "All Clear" : prevClearedFully ? "Prev Cleared" : "Partial Prev"}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600">
                                  Cleared <strong className="text-emerald-700">{rupees(a.clearedPrevious)}</strong> prev
                                  {a.paidForCurrent > 0 ? ` + ${rupees(a.paidForCurrent)} ${monthShort}` : ""}
                                  {a.paidAsAdvance > 0 ? ` + ${rupees(a.paidAsAdvance)} adv` : ""}
                                  {a.previousRemaining > 0
                                    ? ` · ${rupees(a.previousRemaining)} prev left`
                                    : a.currentRemaining > 0
                                      ? ` · ${rupees(a.currentRemaining)} ${monthShort} due`
                                      : ""}
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
                              Paid {rupees(a.paidInMonth)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="rounded-xl bg-slate-50 px-4 py-4 text-center text-sm text-slate-500">
                      No payments received toward previous months during {monthName(ym)}.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Accordion 3: 6-Month & Annual Trend */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 px-4 py-3.5">
              <button
                type="button"
                aria-expanded={openOverviewSections.trend}
                onClick={() => toggleOverviewSection("trend")}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600">
                  <BarChart3 className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#13234a]">
                    {annual ? "Annual Trend" : "6-Month Trend"}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    Collected vs expenses bar graph
                  </p>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <div className="flex gap-0.5 rounded-full bg-slate-100 p-0.5" role="group" aria-label="Graph period">
                  <button
                    type="button"
                    onClick={() => {
                      setAnnual(false);
                      setOpenOverviewSections((prev) => ({ ...prev, trend: true }));
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      !annual ? "bg-[#13234a] text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    6M
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnnual(true);
                      setOpenOverviewSections((prev) => ({ ...prev, trend: true }));
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      annual ? "bg-[#13234a] text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Annual
                  </button>
                </div>
                <button
                  type="button"
                  aria-label={openOverviewSections.trend ? "Collapse Trend Chart" : "Expand Trend Chart"}
                  onClick={() => toggleOverviewSection("trend")}
                  className="flex size-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
                >
                  {openOverviewSections.trend ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
              </div>
            </div>

            {openOverviewSections.trend ? (
              <div className="border-t border-slate-100 px-4 pb-4 pt-3">
                {shownTrend.some((t) => t.collected > 0 || t.expenses > 0) ? (
                  <ChartContainer
                    config={{
                      collected: { label: "Collected", color: "#0284c7" },
                      expenses: { label: "Expenses", color: "#13234a" },
                    }}
                    className="h-60 w-full"
                  >
                    <BarChart data={shownTrend} margin={{ left: 4, right: 4, top: 8 }}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={46}
                        tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="collected" fill="var(--color-collected)" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <p className="rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">
                    No payments or expenses recorded in this period yet.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          {/* Accordion 4: CA Audit & Monthly Reports */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <button
              type="button"
              aria-expanded={openOverviewSections.reports}
              onClick={() => toggleOverviewSection("reports")}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                  <FileSpreadsheet className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#13234a]">
                    {annual ? "Annual CA Audit Reports" : "CA Audit & Monthly Reports"}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    Prepare, review &amp; download PDF / CSV statements
                  </p>
                </div>
              </div>
              {openOverviewSections.reports ? (
                <ChevronUp className="size-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="size-4 shrink-0 text-slate-400" />
              )}
            </button>
            {openOverviewSections.reports ? (
              <div className="border-t border-slate-100 px-4 pb-4">
                <DashboardReports mode={annual ? "yearly" : "monthly"} />
              </div>
            ) : null}
          </div>

          {/* Accordion 5: Managing Committee Board */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            <button
              type="button"
              aria-expanded={openOverviewSections.board}
              onClick={() => toggleOverviewSection("board")}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-violet-50 text-violet-700">
                  <Users className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#13234a]">Managing Committee Board</p>
                  <p className="truncate text-xs text-slate-500">
                    President, Secretary &amp; Treasurer directory
                  </p>
                </div>
              </div>
              {openOverviewSections.board ? (
                <ChevronUp className="size-4 shrink-0 text-slate-400" />
              ) : (
                <ChevronDown className="size-4 shrink-0 text-slate-400" />
              )}
            </button>
            {openOverviewSections.board ? (
              <div className="border-t border-slate-100 p-3">
                <CommitteeBoard />
              </div>
            ) : null}
          </div>
        </section> : null}

        {canConfirmPayments(role) && view === "payments" && visiblePending.length > 0 ? (
          <Panel className="mt-6">{paymentsToConfirmContent}</Panel>
        ) : null}

      </div>

      {addOpen ? (
        <FlatForm
          title="Add flat"
          onClose={() => setAddOpen(false)}
          onSaved={async () => {
            setAddOpen(false);
            await load(ym);
          }}
        />
      ) : null}

      <PaymentProofModal target={proofTarget} onClose={() => setProofTarget(null)} />

      {editFlat ? (
        <FlatForm
          title={`Edit flat ${editFlat.flat_number}`}
          flat={editFlat}
          onClose={() => setEditFlat(null)}
          onSaved={async () => {
            setEditFlat(null);
            await load(ym);
          }}
        />
      ) : null}

      {cashFor ? (
        <CashForm
          flat={cashFor}
          onClose={() => setCashFor(null)}
          onSaved={async () => {
            setCashFor(null);
            await load(ym);
          }}
        />
      ) : null}

      {loginFor ? (
        <LoginForm
          flat={loginFor}
          onClose={() => setLoginFor(null)}
          onSaved={async () => {
            setLoginFor(null);
            await load(ym);
          }}
        />
      ) : null}

      {historyFor ? (
        <FlatHistory flat={historyFor} onClose={() => setHistoryFor(null)} />
      ) : null}
    </main>
  );
}

export function SettingsForm({
  settings,
  onSaved,
}: {
  settings: { upi_id: string; payee_name: string };
  onSaved: () => Promise<void>;
}) {
  const [upiId, setUpiId] = useState(settings.upi_id ?? "");
  const [payee, setPayee] = useState(settings.payee_name ?? "");
  useEffect(() => {
    setUpiId(settings.upi_id ?? "");
    setPayee(settings.payee_name ?? "");
  }, [settings.upi_id, settings.payee_name]);
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className="mt-5 grid gap-4 md:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setOk("");
        setError("");
        try {
          const user = await getFirebaseUser();
          const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
          await saveSocietySettings({ upi_id: upiId.trim(), payee_name: payee.trim() }, societyId);
          setBusy(false);
          setOk("Saved.");
          await onSaved();
        } catch (err) {
          setBusy(false);
          setError(err instanceof Error ? err.message : "Could not save UPI details.");
        }
      }}
    >
      <Field
        label="UPI ID"
        value={upiId}
        placeholder="society@bank"
        onChange={(e) => setUpiId(e.target.value)}
      />
      <Field label="Name shown to residents" value={payee} onChange={(e) => setPayee(e.target.value)} />
      <div className="md:col-span-2 flex flex-wrap items-center gap-3">
        <ClayButton type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save UPI details"}
        </ClayButton>
        {ok ? <Notice tone="ok">{ok}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>
    </form>
  );
}

export function FlatForm({
  title,
  flat,
  scope = "flat",
  onClose,
  onSaved,
}: {
  title: string;
  scope?: "flat" | "owner" | "tenant";
  flat?: Account | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { societyId } = useSessionRole();
  const [flatNumber, setFlatNumber] = useState(flat?.flat_number ?? "");
  const [name, setName] = useState(flat?.resident_name ?? "");
  const [mobile, setMobile] = useState(flat?.mobile ?? "");
  const [occupancy, setOccupancy] = useState<"owner" | "rented">("owner");
  const [membersCount, setMembersCount] = useState("");
  const [tName, setTName] = useState("");
  const [tPhone, setTPhone] = useState("");
  const [tEmail, setTEmail] = useState("");
  const [tStart, setTStart] = useState("");
  const [tEnd, setTEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!flat) return;
    getDoc(doc(getFirebaseFirestore(), "flats", flat.id))
      .then((snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setOccupancy(data["occupancy"] === "rented" ? "rented" : "owner");
        const parsedMembers = parseMembersCount(data["members_count"]);
        setMembersCount(parsedMembers !== null ? String(parsedMembers) : "");
        setTName(typeof data["tenant_name"] === "string" ? data["tenant_name"] : "");
        setTPhone(typeof data["tenant_phone"] === "string" ? data["tenant_phone"] : "");
        setTEmail(typeof data["tenant_email"] === "string" ? data["tenant_email"] : "");
        setTStart(typeof data["tenant_start"] === "string" ? data["tenant_start"] : "");
        setTEnd(typeof data["tenant_end"] === "string" ? data["tenant_end"] : "");
      });
  }, [flat]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!societyId) {
      setError("No active society selected. Please reload or open your society first.");
      return;
    }
    const parsedMembers = membersCount.trim() ? parseMembersCount(membersCount) : null;
    if (membersCount.trim() && parsedMembers === null) {
      setError("Family members count must be between 1 and 50.");
      return;
    }
    setBusy(true);
    setError("");
    if (scope === "flat" && flatNumber.trim()) {
      const targetKey = normalizeFlatKey(flatNumber);
      const existingFlats = await loadSocietyDocs("flats", societyId, { fromServer: true }).catch(() => []);
      const conflict = existingFlats.some(
        (d) =>
          d.id !== flat?.id &&
          belongsToSociety(d.data()["society_id"], societyId) &&
          normalizeFlatKey(d.data()["flat_number"]) === targetKey,
      );
      if (conflict) {
        setBusy(false);
        setError(`Flat ${flatNumber.trim()} already exists in this society. Duplicate flat numbers are not allowed.`);
        return;
      }
    }
    const rented = occupancy === "rented";
    const values = {
      society_id: societyId,
      ...(scope === "flat" ? { flat_number: flatNumber.trim() } : {}),
      ...(scope !== "tenant" ? { resident_name: name.trim(), mobile: mobile.trim() } : {}),
      ...(scope !== "owner" ? { occupancy,
      ...(parsedMembers !== null ? { members_count: parsedMembers } : {}),
      tenant_name: rented ? tName.trim() || null : null,
      tenant_phone: rented ? tPhone.trim() || null : null,
      tenant_email: rented ? tEmail.trim() || null : null,
      tenant_start: rented ? tStart || null : null,
      tenant_end: rented ? tEnd || null : null } : {}),
    };
    const { error: saveError } = await saveAdministrativeChange(
      { module: "flats", action: flat ? "update" : "create", key: flat?.id, values },
      async () => {
        const db = getFirebaseFirestore();
        const now = new Date().toISOString();
        if (flat) {
          await updateDoc(doc(db, "flats", flat.id), { ...values, updated_at: now });
        } else {
          await addDoc(collection(db, "flats"), {
            ...values,
            flat_number: flatNumber.trim(),
            resident_name: name.trim(),
            mobile: mobile.trim(),
            billing_start: now.slice(0, 7),
            resident_user_id: null,
            created_at: now,
            updated_at: now,
          });
        }
        return { error: null };
      },
    );
    setBusy(false);
    if (saveError) {
      setError(saveError.message);
      return;
    }
    await onSaved();
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {scope === "flat" && <Field
          label="Flat number"
          value={flatNumber}
          required
          onChange={(e) => setFlatNumber(e.target.value)}
        />}
        {scope !== "tenant" && <><Field
          label="Owner name"
          value={name}
          required
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          label="Owner mobile number"
          value={mobile}
          required
          onChange={(e) => setMobile(e.target.value)}
        /></>}
        {scope !== "owner" && <><div>
          <p className="mb-2 text-sm font-medium">Occupancy</p>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={occupancy === "owner"}
                onChange={() => setOccupancy("owner")}
              />
              Owner Occupied
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={occupancy === "rented"}
                onChange={() => setOccupancy("rented")}
              />
              Rented
            </label>
          </div>
        </div>
        <Field
          label="Family members living in flat"
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          value={membersCount}
          placeholder="e.g. 4"
          onChange={(e) => setMembersCount(e.target.value)}
        />
        {occupancy === "rented" ? (
          <div className="space-y-4 rounded-2xl bg-muted p-4 ring-1 ring-border">
            <p className="text-sm font-semibold">Tenant details</p>
            <Field label="Tenant name" value={tName} required onChange={(e) => setTName(e.target.value)} />
            <Field label="Tenant phone" value={tPhone} required onChange={(e) => setTPhone(e.target.value)} />
            <Field label="Tenant email" type="email" value={tEmail} onChange={(e) => setTEmail(e.target.value)} />
            <Field label="Tenant start date" type="date" value={tStart} onChange={(e) => setTStart(e.target.value)} />
            <Field label="Tenant end date" type="date" value={tEnd} onChange={(e) => setTEnd(e.target.value)} />
          </div>
        ) : null}
        </>}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

export function CashForm({
  flat,
  onClose,
  onSaved,
}: {
  flat: Account;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const currentMonth = currentMonthLabel();
  const prevDueAmount = Number(flat.previous ?? 0);
  const currDueAmount = Number(flat.currentOutstanding ?? flat.outstanding);
  const hasPrevDue = prevDueAmount > 0;
  const hasCurrDue = currDueAmount > 0;
  const [amount, setAmount] = useState(String(Number(flat.outstanding) || 1500));
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(societyDate());
  const [month, setMonth] = useState(
    hasPrevDue && !hasCurrDue
      ? `Previous dues (before ${currentMonth})`
      : hasPrevDue && hasCurrDue
        ? `Previous dues + ${currentMonth}`
        : currentMonth,
  );
  const [notes, setNotes] = useState("");
  const [cashReviewed, setCashReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = {
      flat_id: flat.id,
      amount: Number(amount),
      method,
      status: "confirmed",
      paid_on: paidOn,
      month_covered: month,
      ...(method === "upi" && reference.trim() ? { reference: reference.trim() } : {}),
      notes: notes.trim() || "Force confirmed by Treasurer",
    };
    const { error: insertError } = await submitPayment(values, cashReviewed);
    setBusy(false);
    if (insertError) {
      setError(insertError.message);
      return;
    }
    await onSaved();
  }

  return (
    <Modal title={`Force confirm receipt · ${flat.flat_number}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(["cash", "upi"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethod(m)}
              className={`rounded-2xl px-4 py-2.5 text-sm font-semibold ring-1 ring-border ${method === m ? "bg-sidebar-accent text-sidebar-accent-foreground ring-sidebar-border" : "bg-card text-foreground"}`}
            >
              {m === "cash" ? "Cash" : "UPI"}
            </button>
          ))}
        </div>
        <Field
          label="Amount received"
          type="number"
          min={1}
          step="1"
          value={amount}
          required
          hint="Part payments are allowed."
          onChange={(e) => setAmount(e.target.value)}
        />
        {method === "upi" ? (
          <Field
            label="Transaction ID / Reference (optional)"
            value={reference}
            placeholder="e.g. T2611231015123456789"
            onChange={(e) => setReference(e.target.value)}
          />
        ) : null}
        <Field
          label="Date"
          type="date"
          value={paidOn}
          max={societyDate()}
          required
          onChange={(e) => setPaidOn(e.target.value)}
        />
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">
            {hasCurrDue ? (
              <button
                type="button"
                onClick={() => {
                  setMonth(currentMonth);
                  setAmount(String(currDueAmount));
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${month === currentMonth ? "bg-[#13234a] text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Present month ({rupees(currDueAmount)})
              </button>
            ) : null}
            {hasPrevDue ? (
              <button
                type="button"
                onClick={() => {
                  setMonth(`Previous dues (before ${currentMonth})`);
                  setAmount(String(prevDueAmount));
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${month.startsWith("Previous dues (before") ? "bg-[#13234a] text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Previous dues ({rupees(prevDueAmount)})
              </button>
            ) : null}
            {hasPrevDue && hasCurrDue ? (
              <button
                type="button"
                onClick={() => {
                  setMonth(`Previous dues + ${currentMonth}`);
                  setAmount(String(Number(flat.outstanding)));
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${month === `Previous dues + ${currentMonth}` ? "bg-[#13234a] text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Both ({rupees(flat.outstanding)})
              </button>
            ) : null}
          </div>
          <Field
            label="Payment description / declared period"
            value={month}
            required
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
        {Number(flat.outstanding) <= 0 ? (
          <Notice tone="error">This flat has no pending dues for {currentMonth}. Duplicate payment is blocked.</Notice>
        ) : null}
        <Field label="Notes (optional)" value={notes} placeholder="e.g. Paid directly / user unable to upload" onChange={(e) => setNotes(e.target.value)} />
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={cashReviewed} onChange={(e) => setCashReviewed(e.target.checked)} />I verified the cash or bank credit; force-confirm this receipt now.</label>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Confirming…" : "Force confirm receipt"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

export function LoginForm({
  flat,
  onClose,
  onSaved,
}: {
  flat: Account;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const create = useServerFn(createResidentLogin);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getDoc(doc(getFirebaseFirestore(), "flats", flat.id))
      .then((snap) => {
        if (!snap.exists()) return;
        const ownerEmail = snap.data()["owner_email"];
        if (typeof ownerEmail === "string" && ownerEmail.trim()) {
          setEmail((prev) => prev || ownerEmail.trim().toLowerCase());
        }
      })
      .catch(() => {});
  }, [flat.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await create({ data: { flatId: flat.id, email: email.trim(), password } });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the login.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Create login · ${flat.flat_number}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Resident email"
          type="email"
          value={email}
          required
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Temporary password"
          value={password}
          required
          minLength={6}
          hint="Share this with the resident. If this owner or committee member already has a login, enter their registered email — this flat will be linked to that login and their existing password stays."
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Linking…" : "Create / link login"}
        </PrimaryButton>
      </form>
    </Modal>
  );
}

function FlatHistory({ flat, onClose }: { flat: Account; onClose: () => void }) {
  const { societyName } = useSessionRole();
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tenant, setTenant] = useState<{ occupancy: string; tenant_name: string | null; tenant_phone: string | null; tenant_email: string | null } | null>(null);

  useEffect(() => {
    const db = getFirebaseFirestore();
    getDoc(doc(db, "flats", flat.id)).then((snap) => {
      if (!snap.exists()) { setTenant(null); setPayments([]); return; }
      const d = snap.data();
      const flatSocId = typeof d["society_id"] === "string" ? d["society_id"].trim() : "";
      setTenant({
        occupancy: String(d["occupancy"] ?? "owner"),
        tenant_name: typeof d["tenant_name"] === "string" ? d["tenant_name"] : null,
        tenant_phone: typeof d["tenant_phone"] === "string" ? d["tenant_phone"] : null,
        tenant_email: typeof d["tenant_email"] === "string" ? d["tenant_email"] : null,
      });
      if (!flatSocId) { setPayments([]); return; }
      getDocs(query(collection(db, "payments"), where("society_id", "==", flatSocId))).then((paySnap) => {
        const rows = paySnap.docs
          .map((p) => ({ id: p.id, ...p.data() }) as unknown as Payment)
          .filter((p) => p.flat_id === flat.id)
          .sort((a, b) => String(b.paid_on ?? "").localeCompare(String(a.paid_on ?? "")));
        setPayments(rows);
      });
    });
  }, [flat.id]);

  return (
    <Modal title={`Flat ${flat.flat_number}`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Owner: {flat.resident_name} · {flat.mobile}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {tenant?.occupancy === "rented"
          ? `Rented · Tenant: ${tenant.tenant_name ?? "-"} · ${tenant.tenant_phone ?? "-"}${tenant.tenant_email ? ` · ${tenant.tenant_email}` : ""}`
          : "Owner Occupied"}
      </p>
      <p className="mt-2 text-sm">
        Amount due now: <span className="font-mono font-semibold">{rupees(flat.outstanding)}</span>
      </p>
      <ul className="mt-4 divide-y divide-border">
        {payments.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">No payments yet.</p>
        ) : null}
        {payments.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-3">
            <div>
              <p className="font-medium">
                {rupees(p.amount)} · {p.month_covered}
              </p>
              <p className="text-xs text-muted-foreground">
                {p.method === "upi" ? "UPI" : "Cash"} · {shortDate(p.paid_on)} ·{" "}
                {p.status === "confirmed"
                  ? "Confirmed"
                  : p.status === "pending"
                    ? "Waiting"
                    : "Not accepted"}
              </p>
            </div>
            {p.status === "confirmed" ? (
              <QuietButton
                onClick={() =>
                  downloadReceipt({
                    receiptNo: p.receipt_no,
                    flatNumber: flat.flat_number,
                    residentName: flat.resident_name,
                    ...(flat.occupancy === "rented" && flat.tenant_name ? { tenantName: flat.tenant_name } : {}),
                    amount: p.amount,
                    method: p.method,
                    paidOn: p.paid_on,
                    monthCovered: p.month_covered,
                    reference: p.reference,
                    ...(societyName ? { societyName } : {}),
                  })
                }
              >
                Receipt
              </QuietButton>
            ) : null}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
