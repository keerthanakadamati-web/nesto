import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { DashboardReports } from "@/components/dashboard-reports";
import { CommitteeBoard } from "@/components/committee-board";
import { FlatRegistrations } from "@/components/flat-registrations";
import { PageLoader } from "@/components/page-loader";
import { BellRing, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ClayButton,
  Eyebrow,
  Field,
  Modal,
  Notice,
  Panel,
  PrimaryButton,
  QuietButton,
  StatusPill,
  Tile,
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
import { saveAdministrativeChange } from "@/lib/approval";
import { loadBillingConfiguration, loadSocietySettings, saveSocietySettings } from "@/lib/configuration";
import { loadSocietyDocs } from "@/lib/society-db";
import { maintenanceStatement } from "@/lib/maintenance";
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
  current_month_amount: number;
  status: string;
  occupancy?: string;
  tenant_name?: string | null;
  tenant_phone?: string | null;
  tenant_email?: string | null;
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
      loadSocietyDocs("flats", societyId),
      loadSocietyDocs("payments", societyId),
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
  // Same issued charges and approved rates as the account views, at the selected month.
  const monthAccounts = accounts.map((a) => {
    const statement = maintenanceStatement(a, paysAll.map((p) => ({ ...p, status: "confirmed" })), ym, rates, bills);
    return { ...a, ...statement, current_month_amount: statement.billed };
  });
  const totalFlats = monthAccounts.length;
  const paidCount = monthAccounts.filter((a) => a.billed > 0 && a.currentOutstanding === 0).length;
  const pendingCount = monthAccounts.filter((a) => a.currentOutstanding > 0).length;
  const monthOutstanding = monthAccounts.reduce(
    (sum, a) => sum + a.currentOutstanding,
    0,
  );
  const totalOutstanding = monthAccounts.reduce((sum, a) => sum + Number(a.outstanding), 0);

  const maxYm = clampAccountingMonth(societyDate().slice(0, 7));
  function shiftMonth(delta: number) {
    const d = new Date(selY ?? 2026, (selM ?? 1) - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    setYm(clampAccountingMonth(next, maxYm));
  }

  const displaySocietyName = formatSocietyName(societyName);
  const unpaidAccounts = monthAccounts.filter((a) => a.currentOutstanding > 0);
  const priorArrears = Math.max(0, totalOutstanding - monthOutstanding);
  const corpusNet = fund ? fund.balance - fund.opening : 0;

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
                    {p.method === "upi" ? "UPI / PhonePe" : "Cash"} · Reference {p.reference || "—"} · {shortDate(p.paid_on)}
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
    <main className="min-h-screen px-4 py-8 md:px-10">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            {role === "admin" ? <a href="/dashboard" className="mb-2 inline-block text-sm font-medium text-primary underline">← Back to Admin home</a> : null}
            <Eyebrow>{view === "overview" ? "Dashboard" : view[0]?.toUpperCase() + view.slice(1)}</Eyebrow>
            <h1 className="font-display text-2xl font-semibold sm:text-3xl">
              {displaySocietyName.toUpperCase()}
            </h1>
            {!roleLoading && (
              <p className="mt-2 text-sm text-muted-foreground">
                Welcome, {name ?? "Name not set"} · {roleLabel(role)}
              </p>
            )}
          </div>
          {view === "flats" ? null : null}
        </header>
        {actionError ? <Notice tone="error">{actionError}</Notice> : null}
        {changeMessage ? <Notice tone="ok">{changeMessage}</Notice> : null}

        {view === "overview" ? <section className="mt-8 space-y-6">
          <FlatRegistrations mode="approvals" onApproved={() => load(ym)} />
          <div className="flex flex-wrap items-center gap-3">
            <Eyebrow>
              {monthName(ym)} · {fyLabel(fyStartOf(new Date(selY ?? 2026, (selM ?? 1) - 1, 1), fyMonth))}
            </Eyebrow>
            <div className="flex items-center gap-2">
              <QuietButton aria-label="Previous month" disabled={ym <= MIN_ACCOUNTING_MONTH} onClick={() => shiftMonth(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </QuietButton>
              <input
                type="month"
                aria-label="Select month and year"
                value={ym}
                min={MIN_ACCOUNTING_MONTH}
                max={maxYm}
                onChange={(e) => {
                  if (e.target.value) setYm(clampAccountingMonth(e.target.value, maxYm));
                }}
                className="rounded-xl border border-border bg-card px-3 py-2 text-sm shadow-sm"
              />
              <QuietButton aria-label="Next month" disabled={ym >= maxYm} onClick={() => shiftMonth(1)}>
                <ChevronRight className="h-4 w-4" />
              </QuietButton>
            </div>
          </div>

          <div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Tile
                label="Collection Status"
                value={`${paidCount} / ${totalFlats} Flats Paid`}
                badge={
                  <span
                    className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
                      pendingCount > 0 ? "bg-clay text-clay-deep" : "bg-sage text-sage-deep"
                    }`}
                  >
                    {pendingCount} Pending
                  </span>
                }
                progress={{ value: paidCount, max: totalFlats }}
              />
              <Tile
                label="Maintenance Collected"
                value={rupees(collected)}
                tone="sage"
                subtitle={`For ${monthName(ym)}`}
              />
              <Tile
                label="Total Outstanding"
                value={rupees(totalOutstanding)}
                tone={totalOutstanding > 0 ? "clay" : "sage"}
                subtitle={`This month: ${rupees(monthOutstanding)} · Prior arrears: ${rupees(priorArrears)}`}
              />
              <Tile
                label="Corpus Fund Balance"
                value={rupees(fund?.balance ?? 0)}
                tone="sage"
                subtitle={
                  fund?.openingRecorded
                    ? `Opening: ${rupees(fund.opening)} (${corpusNet >= 0 ? "+" : "-"}${rupees(Math.abs(corpusNet))} net)`
                    : "Opening balance not recorded"
                }
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <span>As of {shortDate(periodCutoff(ym))}</span>
              <span className="inline-flex items-center gap-2 rounded-md bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
                <span className="size-2 rounded-full bg-muted-foreground/60" aria-hidden="true" />
                Expenses this month: {rupees(spent)}
              </span>
              <span>Advance credit {rupees(monthAccounts.reduce((sum, a) => sum + a.credit, 0))}</span>
            </div>
          </div>

          <div className={`grid grid-cols-1 gap-4 ${canConfirmPayments(role) ? "lg:grid-cols-2" : ""}`}>
            {canConfirmPayments(role) ? <Panel>{paymentsToConfirmContent}</Panel> : null}

            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-display text-xl font-semibold tracking-tight">
                    Pending Maintenance
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Unpaid flats for {monthName(ym)}
                  </p>
                </div>
                {unpaidAccounts.some((a) => Boolean(a.resident_user_id)) ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={notifying !== null}
                    className="gap-1.5"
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
                            amount: a.currentOutstanding,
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
                    <BellRing className="size-4" />
                    {notifying === "all" ? "Notifying…" : "Notify All"}
                  </Button>
                ) : null}
              </div>

              {unpaidAccounts.length > 0 ? (
                <ul className="mt-4 max-h-80 divide-y divide-border overflow-y-auto pr-1">
                  {unpaidAccounts.map((a) => {
                    const lastReminder = reminders.find((r) => r.flat_id === a.id);
                    return (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold">
                              {a.resident_name ? `${a.flat_number} · ${a.resident_name}` : `Flat ${a.flat_number}`}
                            </p>
                            {lastReminder ? (
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  lastReminder.read_at
                                    ? "bg-sage text-sage-deep"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {lastReminder.read_at ? "Seen" : "Notified"}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs font-medium text-clay-deep">
                            Due {rupees(a.currentOutstanding)}
                          </p>
                        </div>
                        {a.resident_user_id ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={notifying !== null}
                            className="gap-1.5"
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
                                  amount: a.currentOutstanding,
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
                          <span className="text-xs text-muted-foreground">No portal login</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : totalFlats === 0 ? (
                <p className="mt-4 rounded-xl bg-muted px-4 py-5 text-center text-sm text-muted-foreground">
                  No flats added yet.
                </p>
              ) : (
                <p className="mt-4 rounded-xl bg-sage/40 px-4 py-5 text-center text-sm font-medium text-sage-deep">
                  All flats are paid for {monthName(ym)}.
                </p>
              )}

              {reminders.length > 0 ? (
                <details className="mt-4 border-t border-border pt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground">
                    Committee messages sent ({reminders.length})
                  </summary>
                  <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-xs text-muted-foreground">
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
            </Panel>
          </div>

          <Panel>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-display text-xl font-semibold tracking-tight">{annual ? "Annual trend" : "Six-month trend"}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Maintenance collected and expenses
                </p>
              </div>
              <div className="flex gap-1 rounded-full bg-muted p-1" role="group" aria-label="Graph period">
                <Button size="sm" variant={annual ? "ghost" : "default"} className="rounded-full" onClick={() => setAnnual(false)}>6 Months</Button>
                <Button size="sm" variant={annual ? "default" : "ghost"} className="rounded-full" onClick={() => setAnnual(true)}>Annual</Button>
              </div>
            </div>
            {shownTrend.some((t) => t.collected > 0 || t.expenses > 0) ? (
              <ChartContainer
                config={{
                  collected: { label: "Collected", color: "var(--color-sage-deep)" },
                  expenses: { label: "Expenses", color: "var(--color-primary)" },
                }}
                className="mt-4 h-64 w-full"
              >
                <BarChart data={shownTrend} margin={{ left: 8, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="collected" fill="var(--color-collected)" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ChartContainer>
            ) : (
              <p className="mt-4 rounded-2xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">
                No payments or expenses recorded in this period yet.
              </p>
            )}
            <DashboardReports mode={annual ? "yearly" : "monthly"} />
          </Panel>

          <CommitteeBoard />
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
    setBusy(true);
    setError("");
    const rented = occupancy === "rented";
    const values = {
      society_id: societyId,
      ...(scope === "flat" ? { flat_number: flatNumber.trim() } : {}),
      ...(scope !== "tenant" ? { resident_name: name.trim(), mobile: mobile.trim() } : {}),
      ...(scope !== "owner" ? { occupancy,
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
  const [amount, setAmount] = useState(String(Number(flat.outstanding) || 1500));
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(societyDate());
  const [month, setMonth] = useState(currentMonthLabel());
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
              {m === "cash" ? "Cash" : "UPI / PhonePe"}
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
        <Field
          label="Payment description / declared period"
          value={month}
          required
          onChange={(e) => setMonth(e.target.value)}
        />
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
  const { role } = useSessionRole();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (role === "secretary") {
        const result = await saveAdministrativeChange({ module: "flats", action: "create_login", key: flat.id, values: { email: email.trim().toLowerCase() } }, async () => ({ error: null }));
        if (result.error) { setError(result.error.message); return; }
        await onSaved();
        return;
      }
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
        {role !== "secretary" ? <Field
          label="Temporary password"
          value={password}
          required
          minLength={6}
          hint="Share this with the resident. If this owner already has a login for another flat, use the same email — this flat will be added to that login and the old password stays."
          onChange={(e) => setPassword(e.target.value)}
        /> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Creating…" : "Create login"}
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
