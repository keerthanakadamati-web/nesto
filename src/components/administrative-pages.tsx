import { PaymentProofModal, type PaymentProofTarget } from "@/components/payment-proof-modal";
import { PageLoader } from "@/components/page-loader";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, PageHero, Panel, QuietButton, StatusPill, Tile } from "@/components/app-ui";
import { Account, Payment, CashForm, FlatForm, LoginForm, SettingsForm } from "@/components/committee-console";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { canConfirmPayments, canDecidePayment, canSubmitChanges, isCommittee, roleLabel } from "@/lib/permissions";
import { fetchUserRole, loadTreasurerUserIds, refreshSessionInfo, useSessionRole } from "@/lib/session";
import { loadSocietyDocs } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";
import { ProfileNameForm } from "@/components/profile-name-form";
import { PushSettings } from "@/components/push-settings";
import { MyFlatDetails } from "@/components/my-flat-details";
import { SignOutPanel } from "@/components/sign-out-panel";
import { saveAdministrativeChange } from "@/lib/approval";
import { fyLabel, fyStartOf, monthName, rupees, shortDate } from "@/lib/format";
import { maintenanceStatement, monthBounds } from "@/lib/maintenance";
import { downloadReceipt, downloadStatement } from "@/lib/receipt";
import { MaintenanceSettings } from "@/components/maintenance-settings";
import { RecurringSchedulesSettings } from "@/components/recurring-expenses";
import { loadBillingConfiguration, loadSocietySettings, saveSocietySettings, type SocietyConfiguration } from "@/lib/configuration";
import type { MaintenanceRate, MaintenanceBill } from "@/lib/billing-config";
import type { HouseTaxPaidRecord } from "@/lib/house-tax";
import { useServerFn } from "@tanstack/react-start";
import { assignRoleByEmail } from "@/lib/role-assignment.functions";
import { clampAccountingMonth, MIN_ACCOUNTING_MONTH, societyDate } from "@/lib/accounting-date";
import { suspectedPaymentGroups } from "@/lib/payment-review";
import { ManageLoginForm } from "@/components/manage-login";
import { FlatRegistrations } from "@/components/flat-registrations";
import { PresidentFlatTools } from "@/components/president-flat-register";
import { PilotAcknowledgments } from "@/components/pilot-acknowledgments";
import { settingsSections } from "@/lib/settings-access";
import { triggerPush } from "@/lib/push-client";
import { backupAndDelete } from "@/lib/recycle-bin";
import { summarizeSocietyMembers } from "@/lib/flat-excel-export";
import { useActiveSocietySlug } from "@/lib/society-url";

type Page = "owners" | "flats" | "tenants" | "maintenance" | "payments" | "settings";
type Flat = Account & {
  occupancy: string;
  floor?: string | null;
  parking_slot?: string | null;
  vehicle_type?: string | null;
  vehicle_numbers?: string | null;
  house_tax_number?: string | null;
  house_tax_cycle?: string | null;
  house_tax_amount?: number | null;
  house_tax_due_date?: string | null;
  house_tax_remind_days?: number | null;
  house_tax_portal_url?: string | null;
  house_tax_paid_cycles?: Record<string, HouseTaxPaidRecord> | null;
  aadhaar_number?: string | null;
  tenant_start?: string | null;
  tenant_end?: string | null;
};
const selectClass = "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20";
function Selector({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return <label className="block text-sm font-medium text-muted-foreground">{label}<select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
function receipt(payment: Payment, flat: Account, societyName?: string | null) {
  downloadReceipt({ receiptNo: payment.receipt_no, flatNumber: flat.flat_number, residentName: flat.resident_name, ...(flat.occupancy === "rented" && flat.tenant_name ? { tenantName: flat.tenant_name } : {}), amount: payment.amount, method: payment.method, paidOn: payment.paid_on, monthCovered: payment.month_covered, reference: payment.reference, ...(societyName ? { societyName } : {}) });
}
function statementPdf(flat: Flat, payments: Payment[], month: string, rates: MaintenanceRate[], bills: MaintenanceBill[], societyName?: string | null) {
  const s = maintenanceStatement(flat, payments, month, rates, bills);
  const [yy, mm] = month.split("-").map(Number) as [number, number];
  const next = `${mm === 12 ? yy + 1 : yy}-${String(mm === 12 ? 1 : mm + 1).padStart(2, "0")}-01`;
  downloadStatement({
    flatNumber: flat.flat_number, ownerName: flat.resident_name, monthLabel: monthName(month), dueDate: s.dueDate,
    billed: s.billed, currentOutstanding: s.currentOutstanding, previous: s.previous, outstanding: s.outstanding, credit: s.credit, status: s.status,
    payments: payments.filter((p) => p.flat_id === flat.id && p.paid_on < next).sort((a, b) => a.paid_on.localeCompare(b.paid_on)).map((p) => ({ date: p.paid_on, amount: p.amount, method: p.method, status: p.status, receiptNo: p.receipt_no })),
    fileName: `Maintenance-${flat.flat_number.replace(/[^a-zA-Z0-9-]/g, "_")}-${month}.pdf`,
    ...(societyName ? { societyName } : {}),
  });
}

export function AdministrativePage({ page }: { page: Page }) {
  const navigate = useNavigate();
  const activeSlug = useActiveSocietySlug();
  const { role, loading, name, userId, email, societyName, societyId: roleSocietyId } = useSessionRole();
  const [resolvedSocId, setResolvedSocId] = useState<string | null>(null);
  const societyId = roleSocietyId ?? resolvedSocId;
  const writable = canSubmitChanges(role);
  const finance = page === "maintenance" || page === "payments";
  const [ready, setReady] = useState(false);
  const [fullAadhaar, setFullAadhaar] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [flats, setFlats] = useState<Flat[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [treasurerIds, setTreasurerIds] = useState<Set<string>>(() => new Set());
  const [settings, setSettings] = useState<SocietyConfiguration | null>(null);
  const [rates, setRates] = useState<MaintenanceRate[]>([]);
  const [bills, setBills] = useState<MaintenanceBill[]>([]);
  const maxMonth = clampAccountingMonth(societyDate().slice(0, 7));
  const [month, setMonth] = useState(maxMonth);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [flatId, setFlatId] = useState("all");
  const [editing, setEditing] = useState<Flat | "new" | null>(null);
  const [cash, setCash] = useState<Flat | null>(null);
  const [forcePickOpen, setForcePickOpen] = useState(false);
  const [forceSearch, setForceSearch] = useState("");
  const [login, setLogin] = useState<Flat | null>(null);
  const [manage, setManage] = useState<Flat | null>(null);
  const [details, setDetails] = useState<Flat | Payment | null>(null);
  const [proofTarget, setProofTarget] = useState<PaymentProofTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError("");
    try {
      const db = getFirebaseFirestore();
      const { societyId: roleSocId } = userId ? await fetchUserRole(userId) : { societyId: null };
      let societyId = roleSocId;
      if (!societyId && activeSlug) {
        const socSnap = await getDocs(query(collection(db, "societies"), where("slug", "==", activeSlug))).catch(() => null);
        societyId = socSnap?.docs[0]?.id ?? null;
      }
      setResolvedSocId(societyId);
      const [configuration, flatDocs, paymentDocs, loadedSettings, loadedTreasurerIds] = await Promise.all([
        page === "settings" ? Promise.resolve({ rates: [], bills: [] }) : loadBillingConfiguration(societyId),
        page === "settings" || !societyId ? Promise.resolve([]) : loadSocietyDocs("flats", societyId, { fromServer: true }),
        finance && societyId ? loadSocietyDocs("payments", societyId, { fromServer: true }) : Promise.resolve([]),
        page === "settings" || page === "payments" ? loadSocietySettings(societyId) : Promise.resolve(null),
        finance && societyId ? loadTreasurerUserIds(societyId) : Promise.resolve(new Set<string>()),
      ]);
      setRates(configuration.rates);
      setBills(configuration.bills);
      setTreasurerIds(loadedTreasurerIds);
      if (flatDocs.length > 0 || (page !== "settings" && societyId)) {
        const list = flatDocs
          .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
          .map((d) => ({ id: d.id, ...d.data() }) as unknown as Flat)
          .sort((a, b) => String(a.flat_number ?? "").localeCompare(String(b.flat_number ?? ""), undefined, { numeric: true }));
        setFlats(list);
      }
      if (paymentDocs.length > 0 || (finance && societyId)) {
        const list = paymentDocs
          .filter((d) => belongsToSociety(d.data()["society_id"], societyId))
          .map((d) => ({ id: d.id, ...d.data() }) as unknown as Payment)
          .sort((a, b) => String(b.paid_on ?? "").localeCompare(String(a.paid_on ?? "")));
        setPayments(list);
      }
      if (loadedSettings) {
        setSettings(loadedSettings as unknown as SocietyConfiguration);
      }
      if (page === "settings" && (role === "president" || role === "secretary")) {
        const cfg = await loadBillingConfiguration(societyId);
        setRates(cfg.rates);
        setBills(cfg.bills);
      }
    } catch {
      setError("Could not load these records. Please try again.");
    }
  }, [page, role, finance, activeSlug, userId]);
  useEffect(() => {
    let active = true;
    if (loading) return;
    setReady(false);
    (async () => {
      const allowed = role === "treasurer" ? finance || page === "settings" || page === "flats" : isCommittee(role);
      if (!allowed) {
        await navigate({ to: "/my-flat", replace: true });
        return;
      }
      await load();
      if (!active) return;
      setReady(true);
    })();
    return () => { active = false; };
  }, [loading, role, page, finance, load, navigate]);
  async function saved(directLoginMessage?: string) {
    setEditing(null); setCash(null); setLogin(null); setManage(null);
    await load();
    if (directLoginMessage) {
      setMessage(directLoginMessage);
    } else if (role === "secretary") {
      setMessage("Submitted for President approval.");
    }
  }
  async function decide(payment: Payment, confirmed: boolean) {
    setBusy(true);
    try {
      const db = getFirebaseFirestore();
      await updateDoc(doc(db, "payments", payment.id), {
        status: confirmed ? "confirmed" : "rejected",
        updated_at: new Date().toISOString(),
      });
      triggerPush({ eventType: "payment_decided", eventId: payment.id });
      setMessage(confirmed ? "Payment confirmed." : "Payment marked not received.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update payment.");
    } finally {
      setBusy(false);
    }
  }
  if (!ready) return <PageLoader title={`Loading ${page}…`} subtitle="Fetching society records" />;
  const { start, next } = monthBounds(month);
  const rows = flats.map((f) => ({ ...f, flat_number: String(f.flat_number ?? "").trim(), ...maintenanceStatement(f, payments, month, rates, bills) })).filter((f) => `${f.flat_number} ${f.resident_name ?? ""} ${finance && role === "treasurer" ? "" : (f.tenant_name ?? "")}`.toLowerCase().includes(search.toLowerCase()) && (page !== "maintenance" || status === "all" || f.status === status));
  const transactions = payments.filter((p) => (!month || p.paid_on >= start && p.paid_on < next) && (flatId === "all" || p.flat_id === flatId) && (status === "all" || p.status === status));
  const selectedFlat = details && "flat_number" in details ? details : undefined;
  const selectedPayment = details && "flat_id" in details ? details : undefined;
  const paymentFlat = selectedPayment ? flats.find((f) => f.id === selectedPayment.flat_id) : undefined;
  const suspects = suspectedPaymentGroups(payments);
  const sections = settingsSections(role, settings !== null);
  const forceFlatOptions =
    page === "payments" && canConfirmPayments(role)
      ? (role === "treasurer"
          ? flats.filter((f) => f.resident_user_id !== userId && f.tenant_user_id !== userId)
          : flats
        )
          .map((f) => {
            const st = maintenanceStatement(f, payments, maxMonth, rates, bills);
            return {
              ...f,
              flat_number: String(f.flat_number ?? "").trim(),
              ...st,
              current_month_amount: st.billed,
            };
          })
          .sort((a, b) => {
            const aDue = a.outstanding > 0 ? 0 : 1;
            const bDue = b.outstanding > 0 ? 0 : 1;
            if (aDue !== bDue) return aDue - bDue;
            return a.flat_number.localeCompare(b.flat_number, undefined, { numeric: true });
          })
      : [];
  const filteredForceFlats = forceFlatOptions.filter((f) =>
    `${f.flat_number} ${f.resident_name ?? ""}`.toLowerCase().includes(forceSearch.trim().toLowerCase()),
  );

  return <main className="min-h-screen px-3 py-4 md:px-10 md:py-8"><div className="mx-auto max-w-6xl space-y-5">
    <PageHero
      eyebrow={societyName ?? "Your apartment"}
      title={<span className="capitalize">{page === "flats" ? "Flats & Residents" : page}</span>}
      subtitle={page === "flats" ? "Flat, owner, login and tenant details in one place." : page === "settings" ? "Society configuration, roles and preferences." : page === "payments" && canConfirmPayments(role) ? "Use the button to record cash or confirm offline UPI payments." : undefined}
      actions={
        <>
          {page === "flats" && role === "president" ? <PresidentFlatTools hero onReveal={setFullAadhaar} /> : null}
          {page === "payments" && canConfirmPayments(role) ? (
            <Button
              type="button"
              onClick={() => {
                setForceSearch("");
                setForcePickOpen(true);
              }}
              className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#13234a] shadow-sm hover:bg-sky-50"
            >
              <Plus className="size-4" />
              Record Cash / Force Confirm
            </Button>
          ) : null}
        </>
      }
    />
    {error && <div className="flex flex-wrap items-center gap-3"><Notice tone="error">{error}</Notice><QuietButton onClick={load}>Retry</QuietButton></div>}{message && <Notice tone="ok">{message}</Notice>}
    {page === "flats" && <FlatRegistrations mode="all" onApproved={load} />}
    {page === "settings" ? <>
      <Panel>
        <h2 className="text-lg font-bold text-[#13234a] sm:text-xl">My profile</h2>
        <p className="mt-1 text-sm text-muted-foreground">{name ?? "Name not set"} · {roleLabel(role)} · {email}</p>
        {userId && <ProfileNameForm userId={userId} initialName={name} />}
        {userId && <PushSettings userId={userId} />}
      </Panel>
      {userId && <MyFlatDetails userId={userId} />}
      {sections.roles && <Panel><RoleSettings /></Panel>}
      {sections.acknowledgments && <PilotAcknowledgments role={role} />}
      {sections.recurring && <RecurringSchedulesSettings role={role} writable />}
      {sections.apartment && settings && <Panel><GeneralSettings settings={settings} rates={rates} onSaved={load} writable={writable} role={role} /></Panel>}
      <SignOutPanel />
    </> : <>
      <Panel className="p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {finance && <Field label="Month and year" type="month" min={MIN_ACCOUNTING_MONTH} max={maxMonth} value={month} onChange={(e) => { if (e.target.value) setMonth(clampAccountingMonth(e.target.value, maxMonth)); }} />}
          {page !== "payments" && <Field label="Search flat or owner" value={search} onChange={(e) => setSearch(e.target.value)} />}
          {page === "payments" && <Selector label="Flat" value={flatId} onChange={setFlatId} options={[{ value: "all", label: "All flats" }, ...flats.map((f) => ({ value: f.id, label: f.flat_number }))]} />}
          {finance && <Selector label="Payment status" value={status} onChange={setStatus} options={[{ value: "all", label: "All statuses" }, ...(page === "payments" ? [{ value: "confirmed", label: "Confirmed" }, { value: "pending", label: "Pending confirmation" }, { value: "rejected", label: "Not received" }] : [{ value: "paid", label: "Paid" }, { value: "partial", label: "Partially Paid" }, { value: "outstanding", label: "Unpaid" }])]} />}
        </div>
      </Panel>
      {page === "maintenance" && <div className="grid gap-4 sm:grid-cols-3"><Tile label="Monthly bills" value={rupees(rows.reduce((t, f) => t + f.billed, 0))} /><Tile label="Carried-forward dues remaining" value={rupees(rows.reduce((t, f) => t + f.previous, 0))} /><Tile label="Outstanding" value={rupees(rows.reduce((t, f) => t + f.outstanding, 0))} tone="clay" /></div>}
      {page === "flats" && (() => {
        const s = summarizeSocietyMembers(flats);
        const rentedCount = flats.filter((f) => f.occupancy === "rented").length;
        return (
          <div className="grid gap-4 sm:grid-cols-3">
            <Tile label="Total flats" value={String(s.flatCount)} />
            <Tile
              label="Total members in society"
              value={String(s.totalMembers)}
              subtitle={`Recorded across ${s.recordedFlatsCount} of ${s.flatCount} flats`}
              tone="sage"
            />
            <Tile
              label="Rented flats"
              value={String(rentedCount)}
              subtitle={`${s.flatCount - rentedCount} owner occupied`}
            />
          </div>
        );
      })()}
      {page === "payments" ? <>
        {suspects.length > 0 && <Panel><h2 className="text-lg font-bold text-[#13234a] sm:text-xl">Possible duplicate payments</h2><p className="mt-2 text-sm text-muted-foreground">Review the receipts below. These may be separate payments; all records remain included in totals and nothing has been changed.</p><ul className="mt-3 divide-y divide-slate-100">{suspects.map((group) => <li key={group[0]?.id} className="py-3 text-sm">Flat {flats.find((f) => f.id === group[0]?.flat_id)?.flat_number ?? "—"} · {rupees(group[0]?.amount)} each · {shortDate(group[0]?.paid_on)} · {group.map((p) => p.receipt_no).join(" / ")}</li>)}</ul></Panel>}
        <Panel><h2 className="text-lg font-bold text-[#13234a] sm:text-xl">Payment transactions</h2><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-200 text-slate-500"><tr>{["Flat / owner", "Date", "Amount", "Method", "Status", "Actions"].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{transactions.map((p) => { const f = flats.find((f) => f.id === p.flat_id); return <tr key={p.id} className="border-b border-slate-100"><td className="p-3">{f?.flat_number ?? "—"}<span className="block text-muted-foreground">{f?.resident_name}</span></td><td className="p-3 whitespace-nowrap">{shortDate(p.paid_on)}</td><td className="p-3 whitespace-nowrap font-semibold">{rupees(p.amount)}</td><td className="p-3">{p.method === "upi" ? "UPI" : "Cash"}</td><td className="p-3"><StatusPill status={p.status} /></td><td className="p-3"><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setDetails(p)}>Details</Button>{p.method === "upi" && <Button variant="outline" onClick={() => setProofTarget({ paymentId: p.id, flatId: p.flat_id, paidOn: p.paid_on, ...(f?.flat_number ? { flatNumber: f.flat_number } : {}), amount: p.amount, reference: p.reference })}>View proof</Button>}{p.status === "confirmed" && f && <Button variant="outline" onClick={() => receipt(p, f, societyName)}>Receipt</Button>}{p.status === "pending" && canDecidePayment(role, { recorded_by: p.recorded_by, flat_owner_user_id: f?.resident_user_id, flat_tenant_user_id: f?.tenant_user_id, requires_president_approval: p.requires_president_approval }, userId, treasurerIds) && <><Button disabled={busy} onClick={() => decide(p, true)}>Confirm</Button><Button variant="outline" disabled={busy} onClick={() => decide(p, false)}>Not received</Button></>}</div></td></tr>; })}</tbody></table>{!transactions.length && <p className="py-6 text-muted-foreground">No payments for this selection.</p>}</div></Panel>
        {canConfirmPayments(role) && <Panel><h2 className="text-lg font-bold text-[#13234a] sm:text-xl">Payment configuration</h2><SettingsForm settings={settings ?? { upi_id: "", payee_name: "" }} onSaved={load} /></Panel>}
        {canConfirmPayments(role) && <MaintenanceSettings settings={settings ?? ({} as SocietyConfiguration)} rates={rates} onSaved={load} writable={canConfirmPayments(role)} />}
      </> : <Panel><div className="divide-y divide-slate-100">{!rows.length && <p className="py-6 text-muted-foreground">No matching flats.</p>}{rows.map((f) => <article key={f.id} className="grid items-start gap-4 py-4 first:pt-0 last:pb-0 md:grid-cols-[0.6fr_1.4fr_auto]"><p className="font-bold text-[#13234a]">{f.flat_number}</p><div>
        {page === "tenants" ? <><p className="font-semibold">{f.occupancy === "rented" ? f.tenant_name || "No tenant recorded" : "Owner Occupied"}</p>{f.occupancy === "rented" && <><p className="break-words text-sm text-muted-foreground">{f.tenant_phone || "—"} · {f.tenant_email || "—"} · {f.tenant_user_id ? "Tenant login active" : "No tenant login"}</p><p className="text-sm text-muted-foreground">{shortDate(f.tenant_start)} – {shortDate(f.tenant_end)}</p></>}</> : <><p className="font-semibold">{f.resident_name}</p>{page === "owners" && <p className="text-sm text-muted-foreground">{f.mobile} · {f.resident_user_id ? "Owner login linked" : "No login linked"}</p>}{page === "flats" && <><p className="text-sm text-muted-foreground">Owner mobile {f.mobile || "—"} · {f.resident_user_id ? "Login linked" : "No login yet"}</p><p className="mt-1 text-sm">{f.occupancy === "rented" ? <>Rented to <span className="font-medium">{f.tenant_name || "tenant not recorded"}</span>{f.tenant_phone ? ` · ${f.tenant_phone}` : ""}{f.tenant_start ? ` · ${shortDate(f.tenant_start)} – ${shortDate(f.tenant_end)}` : ""}{f.tenant_user_id ? (f.tenant_email ? ` · Tenant login (${f.tenant_email})` : " · Tenant login active") : " · No tenant login"}</> : "Owner lives here"}</p>{(f.floor || f.members_count || f.parking_slot || f.vehicle_numbers || f.house_tax_number || f.aadhaar_number) && <p className="mt-1 text-sm text-muted-foreground">{[f.floor && `Floor ${f.floor}`, f.members_count && `${f.members_count} ${f.members_count === 1 ? "member" : "members"}`, f.parking_slot && `Parking ${f.parking_slot}`, f.vehicle_type && f.vehicle_type !== "none" && `${f.vehicle_type}${f.vehicle_numbers ? ` ${f.vehicle_numbers}` : ""}`, f.house_tax_number && `House tax ${f.house_tax_number}`, f.aadhaar_number && (fullAadhaar?.[f.id] ? `Aadhaar ${fullAadhaar[f.id]}` : `Aadhaar XXXX XXXX ${f.aadhaar_number.slice(-4)}`)].filter(Boolean).join(" · ")}</p>}</>}{page === "maintenance" && <><p className="mt-1 text-sm">Bill {rupees(f.billed)} · Due {shortDate(f.dueDate)}</p><p className="text-sm">Carried forward {rupees(f.previous)} · Outstanding {rupees(f.outstanding)}</p><div className="mt-2"><StatusPill status={f.status} /></div></>}</>}
      </div><div className="flex flex-wrap gap-2">{page === "maintenance" ? <><Button variant="outline" onClick={() => setDetails(f)}>Statement / history</Button><Button variant="outline" onClick={() => statementPdf(f, payments, month, rates, bills, societyName)}>Download statement</Button></> : <>{writable && <Button variant="outline" onClick={() => setEditing(f)}>Edit</Button>}{(page === "owners" || page === "flats") && !f.resident_user_id && <Button variant="outline" disabled={!writable} onClick={() => setLogin(f)}>Create login</Button>}{(page === "owners" || page === "flats") && f.resident_user_id && (role === "admin" || role === "president") && <Button variant="outline" onClick={() => setManage(f)}>Manage login</Button>}{page === "flats" && (role === "admin" || role === "president") && <Button variant="outline" disabled={busy} onClick={async () => { if (!confirm(`Delete flat ${f.flat_number}? This cannot be undone.`)) return; setBusy(true); setError(""); setMessage(""); try { await backupAndDelete({ societyId, collectionName: "flats", docId: f.id, useSocietySubcol: false, label: `Flat ${f.flat_number} (${f.resident_name || "Owner"})` }); setMessage(`Flat ${f.flat_number} deleted. You can now add a new flat.`); await load(); } catch (err) { setError(err instanceof Error ? err.message : "Could not delete flat."); } finally { setBusy(false); } }}>Delete</Button>}{(page === "tenants" || page === "flats") && f.occupancy === "rented" && writable && <Button variant="outline" onClick={async () => { if (!confirm("Remove tenant details and mark this flat Owner Occupied?")) return; const values = { occupancy: "owner", tenant_name: null, tenant_phone: null, tenant_email: null, tenant_start: null, tenant_end: null }; const result = await saveAdministrativeChange({ module: "flats", action: "update", key: f.id, values }, async () => { await updateDoc(doc(getFirebaseFirestore(), "flats", f.id), { ...values, tenant_user_id: null }); return { error: null }; }); if (result.error) setError(result.error.message); else { setMessage(result.pending ? "Submitted for President approval." : "Tenant details removed."); await load(); } }}>Remove tenant</Button>}</>}</div></article>)}</div></Panel>}
    </>}
  </div>
  {editing && <FlatForm title={editing === "new" ? "Add flat" : `Edit ${page === "tenants" ? "tenant" : page === "owners" ? "owner" : "flat"} · ${editing.flat_number}`} scope={page === "tenants" ? "tenant" : page === "owners" ? "owner" : "flat"} flat={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={saved} />}
  {forcePickOpen && (
    <Modal title="Force confirm payment · Select flat" onClose={() => setForcePickOpen(false)}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Resident paid in cash or needs help submitting? Pick a flat with pending dues to confirm their receipt now.
        </p>
        <Field
          label="Search flat or owner"
          value={forceSearch}
          placeholder="e.g. 102 or owner name"
          onChange={(e) => setForceSearch(e.target.value)}
        />
        <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {filteredForceFlats.length === 0 ? (
            <li className="rounded-xl bg-slate-50 px-4 py-4 text-center text-sm text-slate-500">
              No matching flats found.
            </li>
          ) : (
            filteredForceFlats.map((f) => {
              const hasDue = f.outstanding > 0;
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    disabled={!hasDue}
                    onClick={() => {
                      setForcePickOpen(false);
                      setCash(f);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                      hasDue
                        ? "border-amber-200 bg-amber-50/60 hover:border-amber-300 hover:bg-amber-50"
                        : "cursor-not-allowed border-slate-200/80 bg-slate-50 opacity-65"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#13234a]">
                        Flat {f.flat_number}{f.resident_name ? ` · ${f.resident_name}` : ""}
                      </p>
                      <p className={`text-xs font-semibold ${hasDue ? "text-amber-800" : "text-emerald-700"}`}>
                        {hasDue
                          ? `${rupees(f.outstanding)} pending${f.previous > 0 ? ` (${rupees(f.previous)} prev)` : ""}`
                          : "Paid · No dues pending"}
                      </p>
                    </div>
                    {hasDue ? (
                      <span className="shrink-0 rounded-xl bg-[#13234a] px-3 py-1.5 text-xs font-bold text-white">
                        Select →
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-xl bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                        Paid
                      </span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </Modal>
  )}
  {cash && <CashForm flat={cash} onClose={() => setCash(null)} onSaved={saved} />}{login && <LoginForm flat={login} onClose={() => setLogin(null)} onSaved={() => saved("Flat login linked.")} />}{manage && <ManageLoginForm flat={manage} onClose={() => setManage(null)} onSaved={() => saved("Login updated.")} />}
  {selectedFlat && <Modal title={`Maintenance · ${selectedFlat.flat_number}`} onClose={() => setDetails(null)}><p>{monthName(month)} · Outstanding {rupees(maintenanceStatement(selectedFlat, payments, month, rates, bills).outstanding)}</p><h4 className="mt-4 font-semibold">Payment history</h4><ul className="divide-y divide-border">{payments.filter((p) => p.flat_id === selectedFlat.id && p.paid_on < next).map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3"><span>{shortDate(p.paid_on)} · {rupees(p.amount)} · {p.status}</span>{p.status === "confirmed" && <QuietButton onClick={() => receipt(p, selectedFlat, societyName)}>Receipt</QuietButton>}</li>)}</ul></Modal>}
  {selectedPayment && <Modal title="Payment details" onClose={() => setDetails(null)}><dl className="space-y-3 text-sm">{[["Flat", paymentFlat?.flat_number], ["Date", shortDate(selectedPayment.paid_on)], ["Amount", rupees(selectedPayment.amount)], ["Method", selectedPayment.method], ["Status", selectedPayment.status], ["Month covered", selectedPayment.month_covered], ["Reference", selectedPayment.reference], ["Receipt number", selectedPayment.status === "confirmed" ? selectedPayment.receipt_no : "Not issued"], ["Notes", selectedPayment.notes]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value || "—"}</dd></div>)}</dl>{selectedPayment.method === "upi" && <div className="mt-5"><Button variant="outline" onClick={() => { setDetails(null); setProofTarget({ paymentId: selectedPayment.id, flatId: selectedPayment.flat_id, paidOn: selectedPayment.paid_on, ...(paymentFlat?.flat_number ? { flatNumber: paymentFlat.flat_number } : {}), amount: selectedPayment.amount, reference: selectedPayment.reference }); }}>View payment screenshot</Button></div>}</Modal>}
  <PaymentProofModal target={proofTarget} onClose={() => setProofTarget(null)} />
  </main>;
}

function GeneralSettings({ settings, onSaved, writable, role }: { settings: SocietyConfiguration; rates: MaintenanceRate[]; onSaved: () => Promise<void>; writable: boolean; role: string | null }) {
  const { societyName } = useSessionRole();
  const [name, setName] = useState(societyName || settings.society_name || "");
  useEffect(() => { if (societyName) setName(societyName); }, [societyName]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <>
    <section className="mt-8 border-t border-border pt-6"><h2 className="text-xl font-semibold">Apartment configuration</h2><form className="mt-4 flex flex-wrap items-end gap-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const trimmed = name.trim(); const values = { society_name: trimmed }; const result = await saveAdministrativeChange({ module: "society_settings", action: "update", key: "true", values }, async () => { const db = getFirebaseFirestore(); const user = await getFirebaseUser(); const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null }; await saveSocietySettings(values, societyId); if (societyId) await updateDoc(doc(db, "societies", societyId), { name: trimmed }); refreshSessionInfo(); return { error: null }; }); setBusy(false); setMessage(result.error?.message ?? (result.pending ? "Submitted for President approval." : "Apartment name saved.")); await onSaved(); }}><div className="w-full max-w-md"><Field label="Apartment name" value={name} required disabled={!writable} onChange={(e) => setName(e.target.value)} /></div>{writable && <Button disabled={busy} type="submit">Save apartment name</Button>}</form>{message && <p className="mt-3 text-sm">{message}</p>}</section>
    {(role === "admin" || role === "president" || role === "secretary") && <RoleSettings />}
  </>;
}

function RoleSettings() {
  const { role } = useSessionRole();
  const assignRole = useServerFn(assignRoleByEmail);
  const [user, setUser] = useState("");
  const [chosenRole, setChosenRole] = useState<"resident" | "secretary" | "treasurer" | "president">("resident");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return <section className="mt-8 border-t border-border pt-6"><h2 className="text-xl font-semibold">User roles</h2><form className="mt-4 grid items-end gap-4 md:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setMessage(""); try { const result = await assignRole({ data: { email: user.trim(), role: chosenRole } }); setMessage(result.ok ? result.pending ? "Submitted for President approval." : "User role updated." : result.error); if (result.ok && result.pending) window.dispatchEvent(new Event("approvals-changed")); } catch { setMessage("Could not change this role. Please try again."); } finally { setBusy(false); } }}><Field label="Email Address" type="email" autoComplete="email" value={user} required onChange={(e) => setUser(e.target.value)} /><Selector label="Role" value={chosenRole} onChange={(v) => { if (v === "resident" || v === "secretary" || v === "treasurer" || v === "president") setChosenRole(v); }} options={[{ value: "resident", label: "Resident" }, { value: "secretary", label: "Secretary" }, { value: "treasurer", label: "Treasurer" }, { value: "president", label: "President" }]} /><Button type="submit" disabled={busy}>{role === "secretary" ? "Propose role change" : "Save role"}</Button></form>{message && <p className="mt-3 text-sm">{message}</p>}{role === "secretary" && <Link to="/approvals" className="mt-3 inline-block text-sm text-primary">View proposed changes</Link>}</section>;
}