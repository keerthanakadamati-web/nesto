import { MyFlatDetails } from "@/components/my-flat-details";
import { HouseTaxCard } from "@/components/house-tax-card";
import { CommitteeBoard } from "@/components/committee-board";
import { CommitteeMessagesCard } from "@/components/committee-messages";
import { PageLoader } from "@/components/page-loader";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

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
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { currentMonthLabel, rupees, shortDate } from "@/lib/format";
import { loadBillingConfiguration, loadSocietySettings } from "@/lib/configuration";
import { maintenanceStatement } from "@/lib/maintenance";
import { societyDate } from "@/lib/accounting-date";
import { isCommittee, roleLabel } from "@/lib/permissions";
import { downloadReceipt } from "@/lib/receipt";
import { filterTenantVisiblePayments } from "@/lib/society-scope";
import { useSessionRole } from "@/lib/session";
import { isValidOwnerPin, setStoredPortalMode, usePortalMode } from "@/lib/portal-mode";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import { ProfileNameForm } from "@/components/profile-name-form";
import { PushSettings } from "@/components/push-settings";
import { fetchUserRole, signOutEverything } from "@/lib/session";
import { AnnouncementCard, loadAnnouncements, type Announcement } from "@/components/announcements-ui";
import { classifyPaymentScope, submitPayment, uploadPaymentProof } from "@/lib/payment-submission";
import { PaymentProofModal, type PaymentProofTarget } from "@/components/payment-proof-modal";

function LatestAnnouncement() {
  const { userId, role, joinedDate } = useSessionRole();
  const [latest, setLatest] = useState<Announcement | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    (async () => {
      const { societyId } = userId ? await fetchUserRole(userId) : { societyId: null };
      const committee = isCommittee(role);
      const rows = await loadAnnouncements(true, 1, societyId, {
        isCommittee: committee,
        sinceDate: committee ? null : joinedDate,
      });
      if (active) setLatest(rows[0] ?? null);
    })();
    return () => { active = false; };
  }, [userId, role, joinedDate]);
  return (
    <Panel className="mt-6">
      <p className="font-display text-xl font-semibold tracking-tight">Latest announcement</p>
      <div className="mt-3">
        {latest ? (
          <>
            <AnnouncementCard a={latest} />
            <Link to="/announcements" className="mt-3 inline-block text-sm font-semibold text-primary">
              View all announcements
            </Link>
          </>
        ) : latest === null ? (
          <p className="text-sm text-muted-foreground">No announcements yet.</p>
        ) : null}
      </div>
    </Panel>
  );
}

type Account = {
  id: string;
  society_id: string | null;
  flat_number: string;
  resident_name: string;
  resident_user_id: string | null;
  tenant_name: string | null;
  tenant_phone: string | null;
  tenant_start: string | null;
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
};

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
  const [proofTarget, setProofTarget] = useState<PaymentProofTarget | null>(null);
  const [loadError, setLoadError] = useState("");
  const paymentVersion = useRef(0);

  const account = accounts.find((a) => a.id === selectedId) ?? accounts[0] ?? null;

  const load = useCallback(async () => {
    setLoadError("");
    if (authLoading) return;
    if (!userId) { setLoading(false); return; }
    try {
      const db = getFirebaseFirestore();
      const { societyId: roleSocId } = await fetchUserRole(userId);
      const [ownerSnap, tenantSnap] = await Promise.all([
        getDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId))),
        getDocs(query(collection(db, "flats"), where("tenant_user_id", "==", userId))),
      ]);
      const flatsDocs = !ownerSnap.empty ? ownerSnap.docs : tenantSnap.docs;
      const flatSocId = flatsDocs[0]?.data()?.["society_id"];
      const effectiveSocId = (typeof flatSocId === "string" && flatSocId.trim() ? flatSocId.trim() : roleSocId) ?? null;
      const [paymentsSnap, loadedSettings, config] = await Promise.all([
        effectiveSocId
          ? getDocs(query(collection(db, "payments"), where("society_id", "==", effectiveSocId)))
          : Promise.resolve(null),
        loadSocietySettings(effectiveSocId),
        loadBillingConfiguration(effectiveSocId),
      ]);
      const month = societyDate().slice(0, 7);
      const myFlatIds = new Set(flatsDocs.map((f) => f.id));
      const allPayments: Payment[] = (paymentsSnap?.docs ?? [])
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
      const db = getFirebaseFirestore();
      const explicitSocId = typeof flatSocietyId === "string" && flatSocietyId.trim() ? flatSocietyId.trim() : null;
      let targetSocId = explicitSocId;
      if (!targetSocId) {
        const activeUid = userId ?? (await getFirebaseUser())?.uid ?? null;
        if (activeUid) {
          targetSocId = (await fetchUserRole(activeUid)).societyId;
        }
      }
      if (!targetSocId) { setPayments([]); return; }
      const snap = await getDocs(query(collection(db, "payments"), where("society_id", "==", targetSocId)));
      if (version !== paymentVersion.current) return;
      const pays = snap.docs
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
              Your login is not linked to a flat yet. Please ask the committee to link it.
            </p>
            <QuietButton className="mt-5" onClick={signOut}>
              Sign out
            </QuietButton>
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
        <PageHero
          eyebrow={isTenantView ? "Tenant portal" : "Owner portal"}
          title={
            view === "profile"
              ? "Settings"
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
              ? "Account details, owner PIN & notification preferences"
              : (societyName ?? "Your apartment").toUpperCase()
          }
        />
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
              <div className="flex flex-wrap justify-between gap-3"><span className="text-muted-foreground">Flats</span><span className="min-w-0 break-words font-medium">{accounts.map((a) => a.flat_number).join(", ")}</span></div>
            </div>
            {userId && <ProfileNameForm userId={userId} initialName={isTenantView ? (name ?? account.tenant_name) : (name ?? account.resident_name)} />}
            {userId && !portal.isTenantAccount && accounts.some((a) => occupancyById[a.id] === "rented") && (
              <OwnerPinSettings userId={userId} flatIds={accounts.map((a) => a.id)} />
            )}
            {userId && <PushSettings userId={userId} />}
          </Panel>
          {userId && !isTenantView && <HouseTaxCard userId={userId} />}
          {userId && !isTenantView && <MyFlatDetails userId={userId} />}
          </>
        ) : (<>
        {view === "dashboard" ? (
          <>
            <AccountOverview
              accounts={accounts}
              occupancyById={occupancyById}
              ownerName={isTenantView ? (name ?? account.tenant_name ?? "Tenant") : (name ?? account.resident_name)}
            />
            {userId && !isTenantView ? <HouseTaxCard userId={userId} /> : null}
            {!isTenantView ? (
              <Panel className="mt-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Personal tracker</p>
                  <p className="mt-1 font-display text-xl font-semibold tracking-tight">My Daily Expenses</p>
                  <p className="mt-1 text-sm text-muted-foreground">Private monthly household spend, budget &amp; daily log (visible only to you).</p>
                </div>
                <Link to={societyPath("/daily-expenses", activeSlug) as never} className={quickLink}>
                  Open daily tracker
                </Link>
              </Panel>
            ) : null}
            {userId ? <CommitteeMessagesCard userId={userId} /> : null}
            <LatestAnnouncement />
            <CommitteeBoard />
          </>
        ) : null}
        {view !== "dashboard" && (<>
        {(!portal.isTenantAccount || accounts.length > 1) ? (
          <Panel className="mt-8">
            <p className="font-display text-xl font-semibold tracking-tight">My flats</p>
            <p className="mt-1 text-sm text-muted-foreground">Tap a flat to see its details.</p>
            <ul className="mt-4 divide-y divide-border">
              {accounts.map((a) => (
                <li key={a.id}>
                  <button
                    onClick={() => setSelectedId(a.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left ${
                      a.id === account.id ? "bg-muted" : ""
                    }`}
                  >
                    <div>
                      <p className="font-semibold">Flat {a.flat_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {occupancyById[a.id] === "rented"
                          ? (a.tenant_name ? `Rented · Tenant: ${a.tenant_name}` : "Rented")
                          : "Owner Occupied"}
                      </p>
                    </div>
                    <StatusPill status={a.status} />
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <section className="mt-6 grid gap-6 lg:grid-cols-[1fr_0.95fr]">
          {(view === "maintenance" || view === "payments") && <Panel>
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
              Pay by UPI, then enter the reference number so the committee can confirm it.
            </p>
            <p className="mt-2 text-center text-xs text-muted-foreground">
              Prefer cash? You can also pay the Secretary or Treasurer in cash. They will record
              it and your receipt will appear here.
            </p>
          </Panel>}

          {(view === "maintenance" || view === "payments") && <Panel>
            <p className="font-display text-xl font-semibold tracking-tight">Payment history</p>
            {visiblePayments.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="ledger mt-4 divide-y divide-border">
                {visiblePayments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-3 pl-11">
                    <div>
                      <p className="font-medium">{p.month_covered}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.method === "upi" ? "UPI" : "Cash"} · {shortDate(p.paid_on)} ·{" "}
                        {p.status === "confirmed"
                          ? "Confirmed"
                          : p.status === "pending"
                            ? "Waiting for committee"
                            : "Not accepted"}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm">{rupees(p.amount)}</span>
                      {p.method === "upi" ? (
                        <button type="button" onClick={() => setProofTarget({ paymentId: p.id, flatId: p.flat_id, paidOn: p.paid_on, flatNumber: account.flat_number, amount: p.amount, reference: p.reference })} className="cursor-pointer rounded-full bg-muted px-3 py-1.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-accent">Screenshot</button>
                      ) : null}
                      {p.status === "confirmed" ? (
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
                              monthCovered: p.month_covered,
                              reference: p.reference,
                              ...(societyName ? { societyName } : {}),
                            })
                          }
                          className="cursor-pointer rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary ring-1 ring-primary/30 hover:bg-primary/20"
                        >
                          Receipt
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>}

          {view === "tenants" && !portal.isTenantAccount && (
            <div className="space-y-6">
              <TenantPanel key={account.id} flatId={account.id} onSaved={load} />
              {userId && occupancyById[account.id] === "rented" && (
                <Panel>
                  <OwnerPinSettings userId={userId} flatIds={accounts.map((a) => a.id)} />
                </Panel>
              )}
            </div>
          )}
        </section>
        {view === "maintenance" && userId && !isTenantView ? <HouseTaxCard userId={userId} /> : null}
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
      <PaymentProofModal target={proofTarget} onClose={() => setProofTarget(null)} />
    </main>
  );
}

const quickLink =
  "inline-flex items-center rounded-2xl bg-muted px-4 py-2.5 text-sm font-semibold text-foreground ring-1 ring-border hover:bg-accent";

function AccountOverview({
  accounts,
  occupancyById,
  ownerName,
}: {
  accounts: Account[];
  occupancyById: Record<string, string>;
  ownerName: string;
}) {
  const total = accounts.length;
  const rented = accounts.filter((a) => occupancyById[a.id] === "rented").length;
  const ownerOccupied = total - rented;
  const paid = accounts.filter((a) => a.status === "paid").length;
  const pending = total - paid;
  const outstanding = accounts.reduce((sum, a) => sum + Number(a.outstanding ?? 0), 0);
  const pendingFlats = accounts.filter((a) => a.status !== "paid").length;

  const stats: { label: string; value: string; tone?: "sage" | "clay" | undefined }[] = [
    { label: "Total flats", value: String(total) },
    { label: "Owner occupied", value: String(ownerOccupied) },
    { label: "Rented", value: String(rented) },
    { label: "Maintenance paid", value: String(paid), tone: "sage" },
    { label: "Maintenance pending", value: String(pending), tone: pending > 0 ? "clay" : undefined },
    {
      label: "Total outstanding",
      value: rupees(outstanding),
      tone: outstanding > 0 ? "clay" : "sage",
    },
  ];

  return (
    <Panel>
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        Account overview
      </p>
      <h2 className="mt-1 font-display text-2xl font-bold tracking-tight md:text-3xl">
        Welcome, {ownerName}
      </h2>

      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p
              className={`break-words font-display text-xl font-semibold tabular-nums sm:text-2xl ${
                s.tone === "sage" ? "text-sage-deep" : s.tone === "clay" ? "text-clay-deep" : ""
              }`}
            >
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {outstanding > 0 ? (
        <div className="mt-5 rounded-2xl bg-clay/20 px-4 py-3 text-sm font-medium text-clay-deep">
          {pendingFlats} flat{pendingFlats === 1 ? " has" : "s have"} outstanding maintenance.
        </div>
      ) : null}
    </Panel>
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
  const query = `pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
    payeeDisplay,
  )}&am=${encodeURIComponent(Number(amount || 0).toFixed(2))}&cu=INR&tn=${encodeURIComponent(
    `Maintenance ${account.flat_number}`,
  )}`;
  const upiLink = upiId ? `upi://pay?${query}` : "";
  const phonePeLink = upiId ? `phonepe://pay?${query}` : "";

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
            {m === "upi" ? "UPI / PhonePe" : "Cash"}
          </button>
        ))}
      </div>
      {method === "cash" ? (
        <Notice tone="ok">
          Give the cash to the Treasurer, then tell us below. It will show as paid once the Treasurer confirms they received it.
        </Notice>
      ) : upiId ? (
        <div className="rounded-2xl bg-muted p-4 ring-1 ring-border">
          <p className="text-sm text-muted-foreground">Pay to this UPI ID</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="break-all font-mono text-lg font-semibold">{upiId}</p>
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
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={upiLink}
              className="inline-flex rounded-2xl bg-secondary px-4 py-2.5 text-sm font-semibold text-secondary-foreground"
            >
              Open UPI app
            </a>
            <a
              href={phonePeLink}
              className="inline-flex rounded-2xl border border-sidebar-border bg-sidebar-accent px-4 py-2.5 text-sm font-semibold text-sidebar-accent-foreground"
            >
              Pay with PhonePe
            </a>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Works on your phone. If the app doesn't open, copy the UPI ID above and pay from any UPI app. After paying, come back and enter the reference number below.
          </p>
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

function OwnerPinSettings({ userId, flatIds }: { userId: string; flatIds: string[] }) {
  const [pin, setPin] = useState("");
  const [hasPin, setHasPin] = useState(false);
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
      await Promise.all(
        flatIds.map((id) =>
          updateDoc(doc(db, "flats", id), { owner_pin: pin.trim(), updated_at: new Date().toISOString() }),
        ),
      );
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
          ? "Owner PIN is active. Tenants see only Maintenance, Receipts & Notifications; enter this PIN to switch to Owner view."
          : "Set a 4-digit Owner PIN so your tenant can use this same login for payments & receipts without seeing Owner tabs."}
      </p>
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

function TenantPanel({ flatId, onSaved }: { flatId: string; onSaved: () => void }) {
  const [occupancy, setOccupancy] = useState<"owner" | "rented">("owner");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tenantUserId, setTenantUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  useEffect(() => {
    getDoc(doc(getFirebaseFirestore(), "flats", flatId)).then((snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      setOccupancy(data["occupancy"] === "rented" ? "rented" : "owner");
      setName(typeof data["tenant_name"] === "string" ? data["tenant_name"] : "");
      setPhone(typeof data["tenant_phone"] === "string" ? data["tenant_phone"] : "");
      setEmail(typeof data["tenant_email"] === "string" ? data["tenant_email"] : "");
      setTenantUserId(typeof data["tenant_user_id"] === "string" && data["tenant_user_id"].trim() ? data["tenant_user_id"].trim() : null);
    });
  }, [flatId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOk("");
    try {
      const rented = occupancy === "rented";
      await updateDoc(doc(getFirebaseFirestore(), "flats", flatId), {
        occupancy,
        tenant_name: rented ? name.trim() || null : null,
        tenant_phone: rented ? phone.trim() || null : null,
        tenant_email: rented ? email.trim() || null : null,
        updated_at: new Date().toISOString(),
      });
      setOk("Saved.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save tenant details.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <p className="font-display text-xl font-semibold tracking-tight">Tenant Details</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Tell the committee if your flat is rented. Tenants only get an isolated flat login if the committee links one under Flats &amp; Residents.
      </p>
      {tenantUserId ? (
        <div className="mt-3">
          <Notice tone="ok">
            Isolated tenant login linked{email ? ` (${email})` : ""}. They can see only this flat&apos;s maintenance and society notices.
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
        {occupancy === "rented" ? (
          <>
            <Field label="Tenant name" value={name} required onChange={(e) => setName(e.target.value)} />
            <Field label="Tenant mobile number" type="tel" value={phone} required onChange={(e) => setPhone(e.target.value)} />
            <Field label="Tenant email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {ok ? <Notice tone="ok">{ok}</Notice> : null}
        <PrimaryButton type="submit" className="w-full" disabled={busy}>
          {busy ? "Saving…" : "Save tenant details"}
        </PrimaryButton>
      </form>
    </Panel>
  );
}
