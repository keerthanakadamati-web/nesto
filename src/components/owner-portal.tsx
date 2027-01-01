import { MyFlatDetails } from "@/components/my-flat-details";
import { SignOutPanel } from "@/components/sign-out-panel";
import { PageLoader } from "@/components/page-loader";
import { Button } from "@/components/ui/button";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CheckCircle2, Clock, Copy, Download, ReceiptText, XCircle } from "lucide-react";

import {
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
import { collection, doc, getDoc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { useServerFn } from "@tanstack/react-start";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { manageTenantLogin } from "@/lib/residents.functions";
import { currentMonthLabel, monthName, rupees, shortDate } from "@/lib/format";
import { loadBillingConfiguration, loadSocietySettings } from "@/lib/configuration";
import { maintenanceStatement } from "@/lib/maintenance";
import { societyDate } from "@/lib/accounting-date";
import { isCommittee, roleLabel } from "@/lib/permissions";
import { parseMembersCount } from "@/lib/flat-registration";
import { loadUserMemberFlats } from "@/lib/flat-membership";
import { loadSocietyDocs } from "@/lib/society-db";
import { downloadReceipt } from "@/lib/receipt";
import { filterTenantVisiblePayments } from "@/lib/society-scope";
import { useSessionRole } from "@/lib/session";
import { isValidOwnerPin, setStoredPortalMode, setStoredTenantFlatId, usePortalMode } from "@/lib/portal-mode";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import { ProfileNameForm } from "@/components/profile-name-form";
import { PushSettings } from "@/components/push-settings";
import { fetchUserRole, signOutEverything } from "@/lib/session";
import { classifyPaymentScope, submitPayment, uploadPaymentProof } from "@/lib/payment-submission";

type Account = {
  id: string;
  society_id: string | null;
  flat_number: string;
  resident_name: string;
  resident_user_id: string | null;
  tenant_name: string | null;
  tenant_phone: string | null;
  tenant_start: string | null;
  members_count: number | null;
  mobile: string;
  outstanding: number;
  previous_outstanding: number;
  current_month_amount: number;
  current_outstanding: number;
  advance_credit: number;
  status: string;
};

type Payment = {
  id: string;
  flat_id: string;
  amount: number;
  method: string;
  status: string;
  paid_on: string;
  month_covered: string;
  reference: string | null;
  receipt_no: string;
  recorded_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function formatMonthYearLabel(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) return monthName(trimmed);
  return trimmed || "Monthly Maintenance";
}

function formatSubmissionDateTime(iso: string | null | undefined, fallbackDate: string): string {
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      });
    }
  }
  return shortDate(fallbackDate);
}

export type OwnerView = "dashboard" | "maintenance" | "payments" | "tenants" | "profile";

export function OwnerPortal({ view }: { view: OwnerView }) {
  const { email, name, role, userId, societyName, loading: authLoading } = useSessionRole();
  const portal = usePortalMode();
  const isTenantView = role === "resident" && portal.mode === "tenant";
  const activeSlug = useActiveSocietySlug();
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [occupancyById, setOccupancyById] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [settings, setSettings] = useState<{ upi_id: string; payee_name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [payOpen, setPayOpen] = useState(false);
  const [payMessage, setPayMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const paymentVersion = useRef(0);

  const rentedAccounts = accounts.filter((a) => occupancyById[a.id] === "rented");
  const tenantSourceAccounts = rentedAccounts.length > 0 ? rentedAccounts : accounts;
  const chosenTenantFlat =
    (portal.activeTenantFlatId
      ? tenantSourceAccounts.find((a) => a.id === portal.activeTenantFlatId)
      : undefined) ?? tenantSourceAccounts[0];
  const visibleAccounts = isTenantView ? (chosenTenantFlat ? [chosenTenantFlat] : []) : accounts;
  const rentedOptions = rentedAccounts.map((a) => ({
    id: a.id,
    flatNumber: a.flat_number,
    tenantName: a.tenant_name,
  }));
  const account = visibleAccounts.find((a) => a.id === selectedId) ?? visibleAccounts[0] ?? null;

  const load = useCallback(async () => {
    setLoadError("");
    if (authLoading) return;
    if (!userId) { setLoading(false); return; }
    try {
      const { societyId: roleSocId } = await fetchUserRole(userId);
      const { ownerDocs, tenantDocs } = await loadUserMemberFlats(userId, roleSocId);
      const flatsDocs = ownerDocs.length > 0 ? ownerDocs : tenantDocs;
      const flatSocId = flatsDocs[0]?.data()?.["society_id"];
      const effectiveSocId = (typeof flatSocId === "string" && flatSocId.trim() ? flatSocId.trim() : roleSocId) ?? null;
      const [paymentDocs, loadedSettings, config] = await Promise.all([
        effectiveSocId
          ? loadSocietyDocs("payments", effectiveSocId)
          : Promise.resolve([]),
        loadSocietySettings(effectiveSocId),
        loadBillingConfiguration(effectiveSocId),
      ]);
      const month = societyDate().slice(0, 7);
      const myFlatIds = new Set(flatsDocs.map((f) => f.id));
      const allPayments: Payment[] = paymentDocs
        .filter((d) => myFlatIds.has(String(d.data()["flat_id"] ?? "")))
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
          receipt_no: String(data["receipt_no"] ?? ""),
          recorded_by: typeof data["recorded_by"] === "string" ? data["recorded_by"] : null,
          created_at: typeof data["created_at"] === "string" ? data["created_at"] : null,
          updated_at: typeof data["updated_at"] === "string" ? data["updated_at"] : null,
        };
      });
      const occ: Record<string, string> = {};
      const list: Account[] = flatsDocs
        .map((d) => {
          const data = d.data();
          occ[d.id] = String(data["occupancy"] ?? "owner");
          const flatBase = {
            id: d.id,
            flat_number: String(data["flat_number"] ?? ""),
            resident_name: String(data["resident_name"] ?? ""),
            mobile: String(data["mobile"] ?? ""),
            billing_start: String(data["billing_start"] ?? "2025-01"),
          };
          const st = maintenanceStatement(flatBase, allPayments, month, config.rates, config.bills);
          return {
            id: d.id,
            society_id: typeof data["society_id"] === "string" && data["society_id"].trim() ? data["society_id"].trim() : effectiveSocId,
            flat_number: flatBase.flat_number,
            resident_name: flatBase.resident_name,
            resident_user_id: typeof data["resident_user_id"] === "string" ? data["resident_user_id"] : null,
            tenant_name: typeof data["tenant_name"] === "string" && data["tenant_name"].trim() ? data["tenant_name"].trim() : null,
            tenant_phone: typeof data["tenant_phone"] === "string" && data["tenant_phone"].trim() ? data["tenant_phone"].trim() : null,
            tenant_start: typeof data["tenant_start"] === "string" && data["tenant_start"].trim() ? data["tenant_start"].trim() : null,
            members_count: parseMembersCount(data["members_count"]),
            mobile: flatBase.mobile,
            outstanding: st.outstanding,
            previous_outstanding: st.previous,
            current_month_amount: st.billed,
            current_outstanding: st.currentOutstanding,
            advance_credit: st.credit,
            status: st.status,
          };
        })
        .sort((a, b) => a.flat_number.localeCompare(b.flat_number));
      setAccounts(list);
      setOccupancyById(occ);
      if (loadedSettings) {
        setSettings({ upi_id: String(loadedSettings["upi_id"] ?? ""), payee_name: String(loadedSettings["payee_name"] ?? "") });
      } else {
        setSettings(null);
      }
      setLoading(false);
    } catch {
      setLoadError("Could not load your flat records. Please try again.");
      setLoading(false);
    }
  }, [userId, authLoading]);

  const loadPayments = useCallback(async (flatId: string, flatSocietyId?: string | null) => {
    const version = ++paymentVersion.current;
    setPayments([]);
    try {
      const explicitSocId = typeof flatSocietyId === "string" && flatSocietyId.trim() ? flatSocietyId.trim() : null;
      let targetSocId = explicitSocId;
      if (!targetSocId) {
        const activeUid = userId ?? (await getFirebaseUser())?.uid ?? null;
        if (activeUid) {
          targetSocId = (await fetchUserRole(activeUid)).societyId;
        }
      }
      if (!targetSocId) { setPayments([]); return; }
      const paymentDocs = await loadSocietyDocs("payments", targetSocId);
      if (version !== paymentVersion.current) return;
      const pays = paymentDocs
        .filter((d) => String(d.data()["flat_id"] ?? "") === flatId)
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
            receipt_no: String(data["receipt_no"] ?? ""),
            recorded_by: typeof data["recorded_by"] === "string" ? data["recorded_by"] : null,
            created_at: typeof data["created_at"] === "string" ? data["created_at"] : null,
            updated_at: typeof data["updated_at"] === "string" ? data["updated_at"] : null,
          };
        })
        .sort((a, b) => b.paid_on.localeCompare(a.paid_on));
      setPayments(pays);
    } catch {
      if (version === paymentVersion.current) setLoadError("Could not load payment history. Please try again.");
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (account) loadPayments(account.id, account.society_id);
    return () => { paymentVersion.current++; };
  }, [account?.id, account?.society_id, loadPayments]);

  async function signOut() {
    await signOutEverything({ skipSessionEvent: true });
    window.location.replace("/auth");
  }

  useEffect(() => {
    if (!authLoading && !loading && !account && role === "admin") {
      const target = view === "payments" ? "/payments" : view === "maintenance" ? "/maintenance" : "/dashboard";
      void navigate({ to: target, replace: true });
    }
  }, [authLoading, loading, account, role, view, navigate]);

  if (loadError) return <main className="p-10"><Notice tone="error">{loadError}</Notice><QuietButton onClick={async () => { await load(); if (account) await loadPayments(account.id, account.society_id); }}>Retry</QuietButton></main>;
  if (authLoading || loading || (role === "resident" && portal.loading) || (!account && role === "admin")) {
    return <PageLoader title="Loading your flat…" subtitle="Fetching your dues and payments" />;
  }

  if (!account) {
    return (
      <main className="px-4 py-12 md:px-10">
        <div className="mx-auto max-w-xl">
          <Panel>
            <h1 className="font-display text-2xl font-bold">No flat linked yet</h1>
            <p className="mt-2 text-muted-foreground">
              {isCommittee(role)
                ? "Your committee login is not linked to a flat yet. Open Flats & Residents and tap Create login on your flat with your email to link it."
                : "Your login is not linked to a flat yet. Please ask the committee to link it."}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              {isCommittee(role) ? (
                <PrimaryButton type="button" onClick={() => void navigate({ to: societyPath("/flats", activeSlug) as never })}>
                  Open Flats &amp; Residents
                </PrimaryButton>
              ) : null}
              <QuietButton onClick={signOut}>
                Sign out
              </QuietButton>
            </div>
          </Panel>
        </div>
      </main>
    );
  }

  const isRentedFlat = occupancyById[account.id] === "rented";
  const tenantDisplayName = account.tenant_name ?? (isTenantView ? (name ?? "Tenant") : null);
  const profileDisplayName = isTenantView
    ? (name ?? account.tenant_name ?? "Tenant")
    : (name ?? account.resident_name ?? "Name not set");
  const profileDisplayMobile = isTenantView
    ? (account.tenant_phone ?? "—")
    : (account.mobile || "—");
  const cardContactLine = isTenantView
    ? [tenantDisplayName ?? "Tenant", account.tenant_phone].filter(Boolean).join(" · ")
    : [account.resident_name, account.mobile].filter(Boolean).join(" · ");
  const visiblePayments = filterTenantVisiblePayments(payments, account, isTenantView, userId);
  const currentMonth = currentMonthLabel();
  const pendingFlatPayments = payments.filter((p) => p.flat_id === account.id && p.status === "pending");
  const hasPendingCurrent = pendingFlatPayments.some((p) => {
    const scope = classifyPaymentScope(p.month_covered, currentMonth);
    return scope === "current" || scope === "both";
  });
  const hasPendingPrevious = pendingFlatPayments.some((p) => {
    const scope = classifyPaymentScope(p.month_covered, currentMonth);
    return scope === "previous" || scope === "both";
  });
  const canPayPresent = Number(account.current_outstanding) > 0 && !hasPendingCurrent;
  const canPayPrevious = Number(account.previous_outstanding) > 0 && !hasPendingPrevious;
  const canPayAnything = canPayPresent || canPayPrevious;
  const payableAmount =
    (canPayPresent ? Number(account.current_outstanding) : 0) +
    (canPayPrevious ? Number(account.previous_outstanding) : 0);

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-6xl space-y-5">
        {!(isTenantView && view === "maintenance") ? (
          <PageHero
            eyebrow={isTenantView ? "Tenant portal" : "Owner portal"}
            title={
              view === "profile"
                ? "My Profile"
                : view === "maintenance"
                  ? "Maintenance & Receipts"
                  : view === "payments"
                    ? "My Payments"
                    : view === "tenants"
                      ? "My Tenants"
                      : (societyName ?? "Your apartment").toUpperCase()
            }
            subtitle={
              view === "profile"
                ? "Personal profile, flat details & notification preferences"
                : (societyName ?? "Your apartment").toUpperCase()
            }
          />
        ) : null}
        {payMessage ? <Notice tone="ok">{payMessage}</Notice> : null}

        {view === "profile" ? (<>
          <Panel className="mt-8">
            <p className="font-display text-xl font-semibold tracking-tight">My profile</p>
            <p className="mt-1 text-sm text-muted-foreground">Ask the committee if anything here is wrong.</p>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Name</span><span className="font-medium">{profileDisplayName}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Role</span><span className="font-medium">{roleLabel(role)}</span></div>
              <div className="flex flex-wrap justify-between gap-3"><span className="text-muted-foreground">Email</span><span className="min-w-0 break-all font-medium">{email}</span></div>
              <div className="flex justify-between gap-3"><span className="text-muted-foreground">Mobile</span><span className="font-medium">{profileDisplayMobile}</span></div>
              <div className="flex flex-wrap justify-between gap-3"><span className="text-muted-foreground">Flats</span><span className="min-w-0 break-words font-medium">{visibleAccounts.map((a) => a.flat_number).join(", ")}</span></div>
            </div>
            {userId && <ProfileNameForm userId={userId} initialName={isTenantView ? (name ?? account.tenant_name) : (name ?? account.resident_name)} />}
            {userId && !portal.isTenantAccount && visibleAccounts.some((a) => occupancyById[a.id] === "rented") && (
              <OwnerPinSettings
                userId={userId}
                flatIds={visibleAccounts.map((a) => a.id)}
                rentedFlats={rentedOptions}
                activeTenantFlatId={portal.activeTenantFlatId}
              />
            )}
            {userId && <PushSettings userId={userId} />}
          </Panel>
          {userId && !isTenantView && <MyFlatDetails userId={userId} />}
          <SignOutPanel />
          </>
        ) : (<>
        {view === "dashboard" ? (
          <AccountOverview
            accounts={visibleAccounts}
            occupancyById={occupancyById}
            activeSlug={activeSlug}
            onUpdated={load}
          />
        ) : null}
        {view !== "dashboard" && (<>
        {view === "tenants" && visibleAccounts.length > 1 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Select flat">
            {visibleAccounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setSelectedId(a.id)}
                className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                  a.id === account.id
                    ? "bg-[#13234a] text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                Flat {a.flat_number}
              </button>
            ))}
          </div>
        ) : null}

        {view === "payments" ? (
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-display text-xl font-semibold tracking-tight">Monthly Receipts</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Confirmed maintenance receipts with billing month &amp; year for Flat {account.flat_number}.
                </p>
              </div>
              {visibleAccounts.length > 1 ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Select flat">
                  {visibleAccounts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setSelectedId(a.id)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                        a.id === account.id
                          ? "bg-[#13234a] text-white shadow-sm"
                          : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      Flat {a.flat_number}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {(() => {
              const confirmedReceipts = visiblePayments.filter((p) => p.status === "confirmed");
              if (confirmedReceipts.length === 0) {
                return (
                  <p className="mt-5 text-sm text-muted-foreground">
                    No receipts yet for Flat {account.flat_number}. Once a payment is confirmed, your monthly receipt appears here.
                  </p>
                );
              }
              return (
                <ul className="mt-5 divide-y divide-border">
                  {confirmedReceipts.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                          <ReceiptText className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900">
                            {formatMonthYearLabel(p.month_covered)}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Receipt #{p.receipt_no || "—"} · Paid {shortDate(p.paid_on)} ·{" "}
                            {p.method === "upi" ? "UPI" : "Cash"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {rupees(p.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void downloadReceipt({
                              receiptNo: p.receipt_no,
                              flatNumber: account.flat_number,
                              residentName: account.resident_name,
                              ...(isRentedFlat || isTenantView ? { tenantName: tenantDisplayName } : {}),
                              amount: p.amount,
                              method: p.method,
                              paidOn: p.paid_on,
                              monthCovered: formatMonthYearLabel(p.month_covered),
                              reference: p.reference,
                              ...(societyName ? { societyName } : {}),
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#13234a] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#1a3166]"
                        >
                          <Download className="size-3.5" />
                          Receipt
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              );
            })()}
          </Panel>
        ) : (
        <section className={`${isTenantView && view === "maintenance" ? "mt-2" : "mt-6"} grid gap-6 lg:grid-cols-[1fr_0.95fr]`}>
          {view === "maintenance" && <Panel>
            {visibleAccounts.length > 1 ? (
              <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Select flat">
                {visibleAccounts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedId(a.id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      a.id === account.id
                        ? "bg-[#13234a] text-white shadow-sm"
                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Flat {a.flat_number}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-3xl font-bold tracking-tight">
                  Flat {account.flat_number}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {cardContactLine}
                </p>
              </div>
              <StatusPill status={account.status} />
            </div>

            <div className="mt-6 rounded-3xl bg-muted p-6 text-center ring-1 ring-border">
              <p className="text-sm text-muted-foreground">
                Maintenance for {currentMonthLabel()}
              </p>
              <p className="font-display text-6xl font-bold tracking-tight text-clay-deep">
                {rupees(account.current_month_amount)}
              </p>
            </div>

            <div className="mt-5 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Current maintenance remaining</span>
                <span className="font-mono font-medium">
                  {rupees(account.current_outstanding)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Previous dues remaining</span>
                <span className="font-mono font-medium">
                  {rupees(account.previous_outstanding)}
                </span>
              </div>
              <div className="h-px bg-border" />
              <div className="flex items-center justify-between text-base font-semibold">
                <span>Total amount due</span>
                <span className="font-mono">{rupees(account.outstanding)}</span>
              </div>
            </div>
            {Number(account.advance_credit) > 0 && <p className="mt-3 text-sm text-sage-deep">Advance credit: {rupees(account.advance_credit)}</p>}
            {pendingFlatPayments.length > 0 ? (
              <div className="mt-4">
                <Notice tone="ok">
                  Waiting for committee confirmation:{" "}
                  {pendingFlatPayments
                    .map((p) => `${rupees(p.amount)} (${p.month_covered || currentMonth}, ${p.method === "upi" ? "UPI" : "Cash"})`)
                    .join(" · ")}
                  . Duplicate submissions for pending periods are blocked.
                </Notice>
              </div>
            ) : null}

            <PrimaryButton
              className="mt-6 w-full py-5 text-lg"
              disabled={!canPayAnything}
              onClick={() => setPayOpen(true)}
            >
              {canPayAnything
                ? `Pay Maintenance · ${rupees(payableAmount)}`
                : pendingFlatPayments.length > 0
                  ? "Waiting for committee confirmation"
                  : "Nothing due right now"}
            </PrimaryButton>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              Pay online to the society UPI ID, then share the payment screenshot &amp; Transaction ID so the committee can confirm it.
            </p>
              {!isTenantView ? (
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  Prefer cash? You can also pay the Secretary or Treasurer in cash. They will record
                  it and your receipt will appear under Receipts.
                </p>
              ) : null}
          </Panel>}

          {view === "maintenance" && <Panel>
            <p className="font-display text-xl font-semibold tracking-tight">Payment history</p>
            {visiblePayments.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">No payments submitted yet.</p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {visiblePayments.map((p) => {
                  const isPaid = p.status === "confirmed";
                  const isPending = p.status === "pending";
                  const submittedAt = formatSubmissionDateTime(p.created_at, p.paid_on);
                  const declinedAt =
                    !isPaid && !isPending && p.updated_at
                      ? formatSubmissionDateTime(p.updated_at, p.paid_on)
                      : null;
                  return (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-3.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        {isPaid ? (
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        ) : isPending ? (
                          <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" />
                        ) : (
                          <XCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">
                            {formatMonthYearLabel(p.month_covered)}
                          </p>
                          <p
                            className={`mt-0.5 text-xs font-semibold ${
                              isPaid
                                ? "text-emerald-700"
                                : isPending
                                  ? "text-amber-700"
                                  : "text-rose-700"
                            }`}
                          >
                            {isPaid
                              ? "Paid · Transaction successful"
                              : isPending
                                ? "Pending confirmation"
                                : "Declined"}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Submitted {submittedAt} · {p.method === "upi" ? "UPI" : "Cash"}
                            {declinedAt ? ` · Declined ${declinedAt}` : ""}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold text-slate-900">
                        {rupees(p.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>}

          {view === "tenants" && !portal.isTenantAccount && (
            <>
              {visibleAccounts.length > 1 && (
                <Panel className="lg:col-span-2 p-4 sm:p-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Select flat to manage
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Select flat">
                    {visibleAccounts.map((a) => {
                      const isRented = occupancyById[a.id] === "rented";
                      const active = a.id === account.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setSelectedId(a.id)}
                          className={`rounded-xl px-3.5 py-2 text-left text-xs font-bold transition ${
                            active
                              ? "bg-[#13234a] text-white shadow-sm"
                              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          Flat {a.flat_number} · {isRented ? (a.tenant_name || "Rented") : "Owner Occupied"}
                        </button>
                      );
                    })}
                  </div>
                </Panel>
              )}
              <TenantPanel key={account.id} flatId={account.id} flatNumber={account.flat_number} onSaved={load} />
              {userId && (occupancyById[account.id] === "rented" || rentedOptions.length > 0) && (
                <Panel>
                  <OwnerPinSettings
                    userId={userId}
                    flatIds={accounts.map((a) => a.id)}
                    rentedFlats={rentedOptions}
                    activeTenantFlatId={portal.activeTenantFlatId}
                  />
                </Panel>
              )}
            </>
          )}
        </section>
        )}
        </>)}
        </>)}
      </div>

      {payOpen ? (
        <PayModal
          account={account}
          settings={settings}
          societyName={societyName}
          hasPendingCurrent={hasPendingCurrent}
          hasPendingPrevious={hasPendingPrevious}
          onClose={() => setPayOpen(false)}
          onDone={async () => {
            setPayOpen(false);
            setPayMessage("Payment request sent for Treasurer approval.");
            await load();
            await loadPayments(account.id, account.society_id);
            window.dispatchEvent(new Event("payments-changed"));
            window.dispatchEvent(new Event("approvals-changed"));
          }}
        />
      ) : null}
    </main>
  );
}

function AccountOverview({
  accounts,
  occupancyById,
  activeSlug,
  onUpdated,
}: {
  accounts: Account[];
  occupancyById: Record<string, string>;
  activeSlug: string | null;
  onUpdated: () => Promise<void>;
}) {
  const [editingMembersId, setEditingMembersId] = useState<string | null>(null);
  const [membersDraft, setMembersDraft] = useState("");
  const [membersBusy, setMembersBusy] = useState(false);
  const [membersError, setMembersError] = useState("");
  const total = accounts.length;
  const rented = accounts.filter((a) => occupancyById[a.id] === "rented").length;
  const ownerOccupied = total - rented;
  const paid = accounts.filter((a) => a.status === "paid").length;
  const pending = total - paid;
  const outstanding = accounts.reduce((sum, a) => sum + Number(a.outstanding ?? 0), 0);
  const firstFlat = accounts[0];

  const identityTitle =
    total === 1 && firstFlat
      ? `Flat ${firstFlat.flat_number} · ${occupancyById[firstFlat.id] === "rented" ? "Rented" : "Owner Occupied"}`
      : `${total} Flats · ${accounts.map((a) => a.flat_number).join(", ")}`;

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-gradient-to-br from-[#13234a] via-[#1a3166] to-[#122854] p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-sky-200">
              {total > 1 ? "My Flats Overview" : "My Residence"} · {currentMonthLabel()}
            </p>
            <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              {identityTitle}
            </h2>
          </div>
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-3.5 py-1.5 text-xs font-extrabold ${
              outstanding > 0
                ? "bg-amber-400 text-slate-950"
                : "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-300/40"
            }`}
          >
            {outstanding > 0 ? `Due ${rupees(outstanding)}` : "All Paid ✓"}
          </span>
        </div>

        {total > 1 ? (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-white/15 pt-3 text-xs font-semibold text-sky-100">
            <span className="rounded-full bg-white/10 px-3 py-1">Total flats: {total}</span>
            <span className="rounded-full bg-white/10 px-3 py-1">Owner occupied: {ownerOccupied}</span>
            <span className="rounded-full bg-white/10 px-3 py-1">Rented: {rented}</span>
            <span className="rounded-full bg-white/10 px-3 py-1">Paid: {paid}</span>
            {pending > 0 ? (
              <span className="rounded-full bg-amber-400/25 px-3 py-1 text-amber-200">
                Pending: {pending}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className={`grid gap-4 ${total > 1 ? "sm:grid-cols-2" : ""}`}>
        {accounts.map((a) => {
          const isRented = occupancyById[a.id] === "rented";
          const hasFlatDue = Number(a.outstanding ?? 0) > 0;
          return (
            <Panel key={a.id} className="mt-0 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-2xl font-bold tracking-tight text-slate-900">
                      Flat {a.flat_number}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {isRented
                        ? a.tenant_name
                          ? `Rented · Tenant: ${a.tenant_name}`
                          : "Rented"
                        : "Owner Occupied"}
                    </p>
                  </div>
                  <StatusPill status={a.status} />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">This Month</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {rupees(a.current_month_amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Total Due</p>
                    <p
                      className={`mt-0.5 font-mono text-sm font-bold ${
                        hasFlatDue ? "text-clay-deep" : "text-sage-deep"
                      }`}
                    >
                      {rupees(a.outstanding)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Advance</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {rupees(a.advance_credit)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                {editingMembersId === a.id ? (
                  <form
                    className="flex w-full flex-wrap items-center gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const parsed = parseMembersCount(membersDraft);
                      if (parsed === null) {
                        setMembersError("Enter 1 to 50.");
                        return;
                      }
                      setMembersBusy(true);
                      setMembersError("");
                      try {
                        await updateDoc(doc(getFirebaseFirestore(), "flats", a.id), {
                          members_count: parsed,
                          updated_at: new Date().toISOString(),
                        });
                        setEditingMembersId(null);
                        await onUpdated();
                      } catch {
                        setMembersError("Could not update.");
                      } finally {
                        setMembersBusy(false);
                      }
                    }}
                  >
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={50}
                      required
                      aria-label={`Family members for Flat ${a.flat_number}`}
                      value={membersDraft}
                      onChange={(e) => setMembersDraft(e.target.value)}
                      placeholder="Members"
                      className="h-9 w-24 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-[#13234a]"
                    />
                    <Button type="submit" size="sm" disabled={membersBusy}>
                      {membersBusy ? "Saving…" : "Save"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={membersBusy}
                      onClick={() => {
                        setEditingMembersId(null);
                        setMembersError("");
                      }}
                    >
                      Cancel
                    </Button>
                    {membersError ? <span className="text-xs text-rose-600">{membersError}</span> : null}
                  </form>
                ) : (
                  <>
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <span>
                        Members:{" "}
                        <strong className="text-[#13234a]">
                          {a.members_count ? a.members_count : "Not set"}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMembersId(a.id);
                          setMembersDraft(a.members_count ? String(a.members_count) : "");
                          setMembersError("");
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-[#13234a] hover:bg-slate-100"
                      >
                        {a.members_count ? "Edit" : "+ Add"}
                      </button>
                    </div>
                    <Link
                      to={societyPath(hasFlatDue ? "/my-maintenance" : "/my-payments", activeSlug) as never}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#13234a] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#1a3166]"
                    >
                      {hasFlatDue ? "Pay Bill" : "View Receipts"}
                      <ArrowRight className="size-3.5" />
                    </Link>
                  </>
                )}
              </div>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}

type PayTargetOption = "present" | "previous" | "both";

function PayModal({
  account,
  settings,
  societyName,
  hasPendingCurrent,
  hasPendingPrevious,
  onClose,
  onDone,
}: {
  account: Account;
  settings: { upi_id: string; payee_name: string } | null;
  societyName?: string | null;
  hasPendingCurrent: boolean;
  hasPendingPrevious: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const currentMonth = currentMonthLabel();
  const canPayPresent = Number(account.current_outstanding) > 0 && !hasPendingCurrent;
  const canPayPrevious = Number(account.previous_outstanding) > 0 && !hasPendingPrevious;
  const canPayBoth = canPayPresent && canPayPrevious;
  const initialTarget: PayTargetOption = canPayBoth ? "both" : canPayPresent ? "present" : "previous";

  function amountForTarget(target: PayTargetOption) {
    if (target === "previous") return String(Number(account.previous_outstanding));
    if (target === "present") return String(Number(account.current_outstanding));
    return String(Number(account.previous_outstanding) + Number(account.current_outstanding));
  }

  function labelForTarget(target: PayTargetOption) {
    if (target === "previous") return `Previous dues (before ${currentMonth})`;
    if (target === "both") return `Previous dues + ${currentMonth}`;
    return currentMonth;
  }

  const [payTarget, setPayTarget] = useState<PayTargetOption>(initialTarget);
  const [amount, setAmount] = useState(() => amountForTarget(initialTarget));
  const [method, setMethod] = useState<"upi" | "cash">("upi");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(societyDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [copied, setCopied] = useState(false);
  const [scan, setScan] = useState<{ state: "idle" | "scanning" | "ok" | "warn" | "block"; text: string }>({ state: "idle", text: "" });

  function selectPayTarget(next: PayTargetOption) {
    setPayTarget(next);
    setAmount(amountForTarget(next));
    setError("");
    setProof(null);
    setPreview("");
    setScan({ state: "idle", text: "" });
  }

  // UPI IDs look like name@bank; a trailing ".com" etc. makes UPI apps reject the payment.
  const upiId = (settings?.upi_id?.trim() || "").replace(/^(.+@[a-z0-9]+)\.[a-z.]+$/i, "$1");
  const payeeDisplay = settings?.payee_name || societyName || "Society Maintenance";

  async function pickProof(f: File | null) {
    setProof(f);
    setPreview(f ? URL.createObjectURL(f) : "");
    if (!f) { setScan({ state: "idle", text: "" }); return; }
    setScan({ state: "scanning", text: "Scanning payment screenshot…" });
    try {
      const { scanPaymentScreenshot } = await import("@/lib/payment-scan");
      const expectedAmount = Number(amount);
      const r = await scanPaymentScreenshot(f, {
        upiId,
        name: payeeDisplay,
        ...(Number.isFinite(expectedAmount) && expectedAmount > 0 ? { expectedAmount } : {}),
      });
      if (r.utr) setReference(r.utr);
      if (r.date && r.date <= societyDate()) setPaidOn(r.date);
      const [y, m] = societyDate().split("-").map(Number);
      const label = r.month ? new Date(r.month.year, r.month.month - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" }) : "";
      if (!r.date || !r.month) {
        setScan({ state: "block", text: "Could not read the payment date (day, month, year) from this screenshot. Please upload a clearer UPI receipt." });
      } else if (payTarget !== "previous" && (r.month.year !== y || r.month.month !== m)) {
        setScan({ state: "block", text: `This screenshot is from ${label}. Please upload this month's payment screenshot.` });
      } else if (r.date > societyDate()) {
        setScan({ state: "block", text: "Screenshot date cannot be in the future." });
      } else if (r.failed && !r.success) {
        setScan({ state: "block", text: "This screenshot shows the payment failed or pending. Please upload a successful payment." });
      } else if (Number.isFinite(expectedAmount) && expectedAmount > 0 && !r.amountMatch) {
        setScan({
          state: "block",
          text: `Amount mismatch: maintenance payment is ${rupees(expectedAmount)}, but screenshot shows ${r.detectedAmount !== null ? rupees(r.detectedAmount) : "a different amount"}.`,
        });
      } else if (upiId && !r.upiIdMatch) {
        setScan({ state: "block", text: `Committee UPI / payee (${upiId}) did not match this screenshot. Please upload a valid payment to the committee.` });
      } else if (!upiId && !r.payeeMatch) {
        setScan({ state: "block", text: "Could not confirm this payment was sent to the society. Please upload a valid receipt." });
      } else {
        setScan(
          r.utr
            ? { state: "ok", text: `✓ Verified ${r.date} • ${rupees(expectedAmount)} • Committee UPI matched • Transaction ID auto-filled` }
            : { state: "warn", text: `✓ Verified ${r.date} • ${rupees(expectedAmount)} • Committee UPI matched. Transaction ID not found — please enter it.` },
        );
      }
    } catch {
      setScan({ state: "block", text: "Could not scan the screenshot. Please upload a clearer payment screenshot." });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Please enter a valid payment amount.");
      return;
    }
    if (method === "upi" && scan.state === "block") { setError(scan.text); return; }
    if (method === "upi" && scan.state === "scanning") { setError("Please wait, the screenshot is still being scanned."); return; }
    if (method === "upi" && (!proof || (scan.state !== "ok" && scan.state !== "warn"))) { setError("Please upload a valid payment screenshot that passes scanning."); return; }
    if (method === "upi" && !reference.trim()) { setError("Please enter the UPI Transaction ID."); return; }
    if (proof && proof.size > 5 * 1024 * 1024) { setError("Screenshot must be under 5 MB."); return; }
    setBusy(true);
    setError("");
    const { error: insertError, paymentId } = await submitPayment({
      flat_id: account.id,
      ...(account.society_id ? { society_id: account.society_id } : {}),
      amount: numericAmount,
      method,
      status: "pending",
      paid_on: paidOn,
      ...(method === "upi" ? { reference: reference.trim() } : {}),
      month_covered: labelForTarget(payTarget),
    });
    if (insertError) {
      setBusy(false);
      setError(insertError.message);
      return;
    }
    if (method === "upi" && proof && paymentId) {
      const up = await uploadPaymentProof(account.id, paidOn, paymentId, proof);
      if (up.error && !/exists/i.test(up.error.message)) { setBusy(false); setError(`Payment saved, but the screenshot could not be uploaded (${up.error.message}). Please press the button again.`); return; }
    }
    setBusy(false);
    onDone();
  }

  return (
    <Modal title="Pay maintenance" onClose={onClose}>
      <div className="mb-4 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
          What are you paying for?
        </p>
        <div className="grid gap-2">
          <button
            type="button"
            disabled={!canPayPresent}
            onClick={() => selectPayTarget("present")}
            className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition ${
              payTarget === "present" && canPayPresent
                ? "border-[#13234a] bg-sky-50 ring-2 ring-[#13234a]/20"
                : canPayPresent
                  ? "border-slate-200 bg-white hover:bg-slate-50"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50 opacity-60"
            }`}
          >
            <div>
              <p className="font-bold text-[#13234a]">Present Month ({currentMonth})</p>
              <p className="text-xs text-slate-500">
                {hasPendingCurrent
                  ? "Waiting for Treasurer confirmation"
                  : Number(account.current_outstanding) <= 0
                    ? "Already paid for this month"
                    : "Current month maintenance"}
              </p>
            </div>
            <span className="shrink-0 font-mono text-sm font-extrabold text-[#13234a]">
              {hasPendingCurrent
                ? "Pending"
                : Number(account.current_outstanding) <= 0
                  ? "Paid ✓"
                  : rupees(account.current_outstanding)}
            </span>
          </button>

          <button
            type="button"
            disabled={!canPayPrevious}
            onClick={() => selectPayTarget("previous")}
            className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition ${
              payTarget === "previous" && canPayPrevious
                ? "border-[#13234a] bg-sky-50 ring-2 ring-[#13234a]/20"
                : canPayPrevious
                  ? "border-slate-200 bg-white hover:bg-slate-50"
                  : "cursor-not-allowed border-slate-200/80 bg-slate-50 opacity-60"
            }`}
          >
            <div>
              <p className="font-bold text-[#13234a]">Previous Month Dues</p>
              <p className="text-xs text-slate-500">
                {hasPendingPrevious
                  ? "Waiting for Treasurer confirmation"
                  : Number(account.previous_outstanding) <= 0
                    ? "No previous dues remaining"
                    : "Pending balance from earlier months"}
              </p>
            </div>
            <span className="shrink-0 font-mono text-sm font-extrabold text-[#13234a]">
              {hasPendingPrevious
                ? "Pending"
                : Number(account.previous_outstanding) <= 0
                  ? "₹0 ✓"
                  : rupees(account.previous_outstanding)}
            </span>
          </button>

          {Number(account.previous_outstanding) > 0 && Number(account.current_outstanding) > 0 ? (
            <button
              type="button"
              disabled={!canPayBoth}
              onClick={() => selectPayTarget("both")}
              className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left text-sm transition ${
                payTarget === "both" && canPayBoth
                  ? "border-[#13234a] bg-sky-50 ring-2 ring-[#13234a]/20"
                  : canPayBoth
                    ? "border-slate-200 bg-white hover:bg-slate-50"
                    : "cursor-not-allowed border-slate-200/80 bg-slate-50 opacity-60"
              }`}
            >
              <div>
                <p className="font-bold text-[#13234a]">Both (Previous Dues + {currentMonth})</p>
                <p className="text-xs text-slate-500">
                  {canPayBoth ? "Clear full outstanding in one payment" : "Blocked while a payment is pending"}
                </p>
              </div>
              <span className="shrink-0 font-mono text-sm font-extrabold text-[#13234a]">
                {rupees(Number(account.previous_outstanding) + Number(account.current_outstanding))}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2">
        {(["upi", "cash"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMethod(m); setError(""); }}
            className={`rounded-2xl px-4 py-2.5 text-sm font-semibold ring-1 ring-border ${method === m ? "bg-sidebar-accent text-sidebar-accent-foreground ring-sidebar-border" : "bg-card text-foreground"}`}
          >
            {m === "upi" ? "UPI (Online)" : "Cash"}
          </button>
        ))}
      </div>
      {method === "cash" ? (
        <Notice tone="ok">
          Give the cash to the Treasurer, then tell us below. It will show as paid once the Treasurer confirms they received it.
        </Notice>
      ) : upiId ? (
        <div className="rounded-2xl bg-muted p-4 ring-1 ring-border">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Pay online to this society UPI ID
          </p>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="break-all font-mono text-lg font-semibold text-[#13234a]">{upiId}</p>
              <p className="text-xs text-muted-foreground">Payee: {payeeDisplay}</p>
            </div>
            <button
              type="button"
              aria-label="Copy UPI ID"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(upiId);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                } catch {
                  // Fallback ignored if clipboard permission is blocked
                }
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-card px-3 py-1.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-accent"
            >
              {copied ? <Check className="size-4 text-primary" /> : <Copy className="size-4" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50/80 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
            <p className="font-semibold text-[#13234a]">How to pay &amp; share screenshot:</p>
            <ol className="mt-1 list-inside list-decimal space-y-0.5">
              <li>
                Copy the UPI ID above and pay <strong>{rupees(Number(amount) || 0)}</strong> online using any UPI app (Google Pay, PhonePe, Paytm, BHIM, etc.).
              </li>
              <li>
                Upload the payment screenshot below (the payment date &amp; Transaction ID will auto-fill) and submit for Treasurer confirmation.
              </li>
            </ol>
          </div>
        </div>
      ) : (
        <Notice tone="error">
          The committee has not added a UPI ID yet. Please pay in cash for now.
        </Notice>
      )}

      <form onSubmit={submit} className="mt-5 space-y-4">
        <Field label={method === "cash" ? "Date you gave the cash" : "Actual payment date"} type="date" required max={societyDate()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        <Field
          label="Amount you paid"
          type="number"
          min={1}
          step="1"
          value={amount}
          required
          onChange={(e) => setAmount(e.target.value)}
        />
        {method === "upi" ? (
          <Field
            label="Transaction ID"
            value={reference}
            required
            placeholder="e.g. T2611231015123456789"
            onChange={(e) => setReference(e.target.value)}
          />
        ) : null}
        {method === "upi" ? (
          <div>
            <p className="mb-1.5 text-sm font-medium">Payment screenshot *</p>
            <label className="flex cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-muted px-4 py-4 text-sm font-semibold text-primary">
              {proof ? "Change screenshot" : "📷 Upload payment screenshot"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void pickProof(e.target.files?.[0] ?? null); }} />
            </label>
            {scan.state !== "idle" ? <div className="mt-2"><Notice tone={scan.state === "block" || scan.state === "warn" ? "error" : "ok"}>{scan.text}</Notice></div> : null}
            {preview ? <img src={preview} alt="Payment screenshot preview" className="mt-2 max-h-48 rounded-xl ring-1 ring-border" /> : null}
          </div>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <PrimaryButton
          type="submit"
          className="w-full"
          disabled={
            busy ||
            (method === "upi" &&
              (!proof ||
                (scan.state !== "ok" && !(scan.state === "warn" && reference.trim().length > 0))))
          }
        >
          {busy ? "Saving…" : "I have paid — send for confirmation"}
        </PrimaryButton>
        <p className="text-xs text-muted-foreground">
          If the payment failed or was cancelled, just try again.
        </p>
      </form>
    </Modal>
  );
}

function OwnerPinSettings({
  userId,
  flatIds,
  rentedFlats,
  activeTenantFlatId,
}: {
  userId: string;
  flatIds: string[];
  rentedFlats: { id: string; flatNumber: string; tenantName: string | null }[];
  activeTenantFlatId: string | null;
}) {
  const [pin, setPin] = useState("");
  const [hasPin, setHasPin] = useState(false);
  const [defaultFlatId, setDefaultFlatId] = useState<string | null>(
    activeTenantFlatId ?? rentedFlats[0]?.id ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const db = getFirebaseFirestore();
    if (!flatIds.length) return;
    getDoc(doc(db, "flats", flatIds[0]!)).then((snap) => {
      const existing = snap.exists() ? snap.data()["owner_pin"] : null;
      setHasPin(typeof existing === "string" && isValidOwnerPin(existing));
    }).catch(() => {});
  }, [flatIds]);

  useEffect(() => {
    if (activeTenantFlatId) setDefaultFlatId(activeTenantFlatId);
  }, [activeTenantFlatId]);

  async function selectDefaultTenantFlat(chosenId: string) {
    setMsg(""); setErr("");
    setBusy(true);
    try {
      const db = getFirebaseFirestore();
      await Promise.all(
        rentedFlats.map((rf) =>
          updateDoc(doc(db, "flats", rf.id), {
            tenant_mode_default: rf.id === chosenId,
            updated_at: new Date().toISOString(),
          }),
        ),
      );
      setDefaultFlatId(chosenId);
      setStoredTenantFlatId(userId, chosenId);
      window.dispatchEvent(new Event("portal-pin-updated"));
      const picked = rentedFlats.find((r) => r.id === chosenId);
      setMsg(
        picked
          ? `Default Tenant Mode flat set to Flat ${picked.flatNumber}. Locking into Tenant Mode opens Flat ${picked.flatNumber} only.`
          : "Default Tenant Mode flat updated.",
      );
    } catch {
      setErr("Could not update default flat for Tenant Mode.");
    } finally {
      setBusy(false);
    }
  }

  async function savePin(e: React.FormEvent) {
    e.preventDefault();
    setMsg(""); setErr("");
    if (!isValidOwnerPin(pin)) {
      setErr("Enter a 4-digit numeric PIN (e.g. 1234).");
      return;
    }
    setBusy(true);
    try {
      const db = getFirebaseFirestore();
      const chosenDefault = defaultFlatId ?? rentedFlats[0]?.id ?? null;
      await Promise.all(
        flatIds.map((id) =>
          updateDoc(doc(db, "flats", id), {
            owner_pin: pin.trim(),
            ...(rentedFlats.length > 1 && chosenDefault
              ? { tenant_mode_default: id === chosenDefault }
              : {}),
            updated_at: new Date().toISOString(),
          }),
        ),
      );
      if (chosenDefault) setStoredTenantFlatId(userId, chosenDefault);
      setStoredPortalMode(userId, "owner");
      window.dispatchEvent(new Event("portal-pin-updated"));
      setHasPin(true);
      setPin("");
      setMsg("Owner PIN saved. New logins on this flat will open in Tenant Mode (Payments, Receipts & Notifications only) until you enter this PIN.");
    } catch {
      setErr("Could not save Owner PIN. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={savePin} className="mt-6 border-t border-border pt-6">
      <p className="font-display text-lg font-semibold">Tenant Mode &amp; Owner PIN</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {hasPin
          ? "Owner PIN is active. Tenants see only Bills, Receipts & Notices; enter this PIN to switch to Owner view."
          : "Set a 4-digit Owner PIN so your tenant can use this same login for payments & receipts without seeing Owner tabs."}
      </p>
      {rentedFlats.length > 1 ? (
        <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="text-xs font-bold uppercase tracking-wide text-[#13234a]">
            Default flat opened in Tenant Mode
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Because you have {rentedFlats.length} rented flats on one login, pick which rented flat opens when locked in Tenant Mode (keeping other flats hidden):
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Default Tenant Mode flat">
            {rentedFlats.map((rf) => {
              const active = rf.id === (defaultFlatId ?? rentedFlats[0]?.id);
              return (
                <button
                  key={rf.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void selectDefaultTenantFlat(rf.id)}
                  className={`rounded-xl px-3.5 py-2 text-left text-xs font-bold transition ${
                    active
                      ? "bg-[#13234a] text-white shadow-xs"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  Flat {rf.flatNumber}
                  {rf.tenantName ? ` · ${rf.tenantName}` : ""}
                </button>
              );
            })}
          </div>
          <p className="mt-2.5 text-[11.5px] text-slate-600">
            To let <strong>all</strong> tenants log in separately at the same time, create an isolated tenant login per flat above (or ask your President/Admin under <strong>Flats &amp; Residents → Manage login</strong>).
          </p>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Field
            label={hasPin ? "Change 4-digit PIN" : "Set 4-digit PIN"}
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pin}
            placeholder="••••"
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          />
        </div>
        <PrimaryButton type="submit" disabled={busy || pin.length !== 4}>
          {busy ? "Saving…" : hasPin ? "Update PIN" : "Enable Tenant Mode"}
        </PrimaryButton>
      </div>
      {err ? <div className="mt-3"><Notice tone="error">{err}</Notice></div> : null}
      {msg ? <div className="mt-3"><Notice tone="ok">{msg}</Notice></div> : null}
    </form>
  );
}

function TenantPanel({
  flatId,
  flatNumber,
  onSaved,
}: {
  flatId: string;
  flatNumber: string;
  onSaved: () => void;
}) {
  const runManageTenant = useServerFn(manageTenantLogin);
  const [occupancy, setOccupancy] = useState<"owner" | "rented">("owner");
  const [membersCount, setMembersCount] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [linkedEmail, setLinkedEmail] = useState<string | null>(null);
  const [tenantUserId, setTenantUserId] = useState<string | null>(null);
  const [createLogin, setCreateLogin] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  useEffect(() => {
    getDoc(doc(getFirebaseFirestore(), "flats", flatId)).then((snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const emailVal = typeof data["tenant_email"] === "string" ? data["tenant_email"] : "";
      const linkedUid =
        typeof data["tenant_user_id"] === "string" && data["tenant_user_id"].trim()
          ? data["tenant_user_id"].trim()
          : null;
      const parsedCount = parseMembersCount(data["members_count"]);
      setOccupancy(data["occupancy"] === "rented" ? "rented" : "owner");
      setMembersCount(parsedCount !== null ? String(parsedCount) : "");
      setName(typeof data["tenant_name"] === "string" ? data["tenant_name"] : "");
      setPhone(typeof data["tenant_phone"] === "string" ? data["tenant_phone"] : "");
      setEmail(emailVal);
      setLinkedEmail(linkedUid ? (emailVal.trim().toLowerCase() || null) : null);
      setTenantUserId(linkedUid);
      setCreateLogin(false);
      setPassword("");
    });
  }, [flatId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const parsedMembers = parseMembersCount(membersCount);
    if (membersCount.trim() && parsedMembers === null) {
      setError("Family members count must be between 1 and 50.");
      return;
    }
    setBusy(true);
    setError("");
    setOk("");
    try {
      const db = getFirebaseFirestore();
      const rented = occupancy === "rented";
      if (!rented) {
        if (tenantUserId) {
          const unlinkRes = await runManageTenant({ data: { flatId, action: "unlink" } });
          if (!unlinkRes.ok) {
            setError(unlinkRes.error);
            return;
          }
        }
        await updateDoc(doc(db, "flats", flatId), {
          occupancy: "owner",
          ...(parsedMembers !== null ? { members_count: parsedMembers } : {}),
          tenant_name: null,
          tenant_phone: null,
          tenant_email: null,
          tenant_user_id: null,
          updated_at: new Date().toISOString(),
        });
        setTenantUserId(null);
        setLinkedEmail(null);
        setPassword("");
        setCreateLogin(false);
        setOk("Saved as Owner Occupied. Any previous tenant login has been unlinked.");
        window.dispatchEvent(new Event("portal-pin-updated"));
        onSaved();
        return;
      }

      const trimmedEmail = email.trim().toLowerCase();
      const trimmedPassword = password.trim();
      const emailChanged = Boolean(tenantUserId) && trimmedEmail !== (linkedEmail ?? "");
      const wantsLinkOrPasswordUpdate =
        (!tenantUserId && createLogin) ||
        (Boolean(tenantUserId) && (emailChanged || trimmedPassword.length > 0));

      if (wantsLinkOrPasswordUpdate) {
        if (!trimmedEmail) {
          setError("Enter the tenant's email address to create or update their login.");
          return;
        }
        if (trimmedPassword.length < 6) {
          setError("Enter a temporary password (at least 6 characters) for the tenant login.");
          return;
        }
        const res = await runManageTenant({
          data: {
            flatId,
            action: "link",
            email: trimmedEmail,
            password: trimmedPassword,
            tenantName: name.trim(),
            tenantPhone: phone.trim(),
          },
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        if (parsedMembers !== null) {
          await updateDoc(doc(db, "flats", flatId), {
            members_count: parsedMembers,
            updated_at: new Date().toISOString(),
          });
        }
        setTenantUserId("linked");
        setLinkedEmail(res.email ?? trimmedEmail);
        setPassword("");
        setCreateLogin(false);
        setOk(
          res.linkedExisting
            ? `Tenant details saved & existing login linked (${res.email ?? trimmedEmail}). Reflected in Flats & Residents.`
            : `Tenant details saved & isolated login active (${res.email ?? trimmedEmail}). Reflected in Flats & Residents.`,
        );
        window.dispatchEvent(new Event("portal-pin-updated"));
        onSaved();
        return;
      }

      await updateDoc(doc(db, "flats", flatId), {
        occupancy: "rented",
        ...(parsedMembers !== null ? { members_count: parsedMembers } : {}),
        tenant_name: name.trim() || null,
        tenant_phone: phone.trim() || null,
        tenant_email: trimmedEmail || null,
        updated_at: new Date().toISOString(),
      });
      setOk("Saved tenant details. Reflected in Flats & Residents.");
      window.dispatchEvent(new Event("portal-pin-updated"));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save tenant details.");
    } finally {
      setBusy(false);
    }
  }

  async function unlinkTenantLogin() {
    setBusy(true);
    setError("");
    setOk("");
    try {
      const res = await runManageTenant({ data: { flatId, action: "unlink" } });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setTenantUserId(null);
      setLinkedEmail(null);
      setPassword("");
      setCreateLogin(false);
      setOk("Tenant login unlinked. They can no longer access this flat.");
      window.dispatchEvent(new Event("portal-pin-updated"));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlink tenant login.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <p className="font-display text-xl font-semibold tracking-tight">
        Tenant Details · Flat {flatNumber}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        Mark this flat as Rented and create an isolated tenant login directly — everything updates automatically in Flats &amp; Residents.
      </p>
      {tenantUserId ? (
        <div className="mt-3">
          <Notice tone="ok">
            Isolated tenant login active{linkedEmail || email ? ` (${linkedEmail || email})` : ""}. They can see only Flat {flatNumber}&apos;s bills, receipts, and society notices.
          </Notice>
        </div>
      ) : null}
      <form onSubmit={save} className="mt-4 space-y-4">
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" checked={occupancy === "owner"} onChange={() => setOccupancy("owner")} />
            Owner Occupied
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={occupancy === "rented"} onChange={() => setOccupancy("rented")} />
            Rented
          </label>
        </div>
        {occupancy === "owner" && tenantUserId ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            Saving as <strong>Owner Occupied</strong> will automatically unlink the current tenant login so they lose access.
          </p>
        ) : null}
        <Field
          label="Family members living in flat"
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          value={membersCount}
          placeholder="e.g. 4"
          hint={
            occupancy === "rented"
              ? "Total tenant / household members living in this flat — updates Flats & Residents directly."
              : "Total family members living in this flat — updates Flats & Residents directly."
          }
          onChange={(e) => setMembersCount(e.target.value)}
        />
        {occupancy === "rented" ? (
          <>
            <Field label="Tenant name" value={name} required onChange={(e) => setName(e.target.value)} />
            <Field label="Tenant mobile number" type="tel" value={phone} required onChange={(e) => setPhone(e.target.value)} />
            <Field
              label={createLogin || Boolean(tenantUserId) ? "Tenant login email *" : "Tenant email *"}
              type="email"
              value={email}
              required
              onChange={(e) => setEmail(e.target.value)}
            />
            {!tenantUserId ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium text-[#13234a]">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 rounded border-slate-300"
                    checked={createLogin}
                    onChange={(e) => setCreateLogin(e.target.checked)}
                  />
                  <span>
                    Create isolated tenant login for Flat {flatNumber}
                    <span className="block text-xs font-normal text-muted-foreground">
                      Lets your tenant sign in on their own phone without seeing your other flats or Owner tabs.
                    </span>
                  </span>
                </label>
                {createLogin ? (
                  <Field
                    label="Tenant temporary password *"
                    type="password"
                    value={password}
                    required
                    minLength={6}
                    hint="At least 6 characters. Tenant will be prompted to set their own password after signing in."
                    onChange={(e) => setPassword(e.target.value)}
                  />
                ) : null}
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                    Tenant Login Access
                  </p>
                  <QuietButton type="button" onClick={unlinkTenantLogin} disabled={busy}>
                    Unlink tenant login
                  </QuietButton>
                </div>
                <Field
                  label="Reset tenant password (optional)"
                  type="password"
                  value={password}
                  minLength={6}
                  placeholder="Leave blank to keep existing password"
                  hint="Enter a new 6+ character password only if you want to reset their password or switch tenant emails."
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}
          </>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {ok ? <Notice tone="ok">{ok}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy
            ? "Saving…"
            : occupancy === "rented" && createLogin && !tenantUserId
              ? "Save & create tenant login"
              : occupancy === "rented" && tenantUserId && password.trim().length > 0
                ? "Save & update tenant login"
                : "Save tenant details"}
        </PrimaryButton>
      </form>
    </Panel>
  );
}
