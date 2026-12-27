import { useCallback, useEffect, useState } from "react";
import { Building2, CalendarClock, Check, Copy, ExternalLink, ReceiptText, Settings2 } from "lucide-react";
import { doc, updateDoc } from "firebase/firestore";
import { Field, Modal, Notice, Panel } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";
import { rupees, shortDate } from "@/lib/format";
import { loadUserMemberFlats } from "@/lib/flat-membership";
import { useSessionRole } from "@/lib/session";
import {
  evaluateHouseTaxReminder,
  normalizePaidCycles,
  safeHttpUrl,
  type FlatHouseTaxInput,
  type HouseTaxCycle,
} from "@/lib/house-tax";

export function HouseTaxCard({ userId }: { userId: string }) {
  const { societyId } = useSessionRole();
  const [flats, setFlats] = useState<FlatHouseTaxInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<FlatHouseTaxInput | null>(null);
  const [payFor, setPayFor] = useState<{ flat: FlatHouseTaxInput; periodKey: string; periodLabel: string; defaultAmount: number | null } | null>(null);
  const [feedback, setFeedback] = useState("");

  const load = useCallback(async () => {
    try {
      const { ownerDocs } = await loadUserMemberFlats(userId, societyId);
      const rows: FlatHouseTaxInput[] = ownerDocs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            flat_number: String(data["flat_number"] ?? ""),
            house_tax_number: typeof data["house_tax_number"] === "string" ? data["house_tax_number"] : null,
            house_tax_cycle: typeof data["house_tax_cycle"] === "string" ? data["house_tax_cycle"] : null,
            house_tax_amount: typeof data["house_tax_amount"] === "number" ? data["house_tax_amount"] : null,
            house_tax_due_date: typeof data["house_tax_due_date"] === "string" ? data["house_tax_due_date"] : null,
            house_tax_remind_days: typeof data["house_tax_remind_days"] === "number" ? data["house_tax_remind_days"] : null,
            house_tax_portal_url: typeof data["house_tax_portal_url"] === "string" ? data["house_tax_portal_url"] : null,
            house_tax_paid_cycles: normalizePaidCycles(data["house_tax_paid_cycles"]),
          };
        })
        .sort((a, b) => a.flat_number.localeCompare(b.flat_number));
      setFlats(rows);
    } catch {
      setFlats([]);
    } finally {
      setLoading(false);
    }
  }, [userId, societyId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return null;
  if (!flats.length) {
    return (
      <Panel className="mt-6">
        <p className="font-display text-lg font-semibold">No flat linked to your account yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Once your flat is linked to this login (under Flats &amp; Residents → Create login), your personal house tax tracker will appear here.
        </p>
      </Panel>
    );
  }

  const today = societyDate();

  async function clearPaid(flat: FlatHouseTaxInput, periodKey: string) {
    try {
      const next = { ...normalizePaidCycles(flat.house_tax_paid_cycles) };
      delete next[periodKey];
      await updateDoc(doc(getFirebaseFirestore(), "flats", flat.id), {
        house_tax_paid_cycles: next,
        updated_at: new Date().toISOString(),
      });
      setFeedback(`Marked ${periodKey} unpaid for Flat ${flat.flat_number}.`);
      await load();
    } catch {
      setFeedback("Could not update house tax status.");
    }
  }

  return (
    <Panel className="mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Owner property compliance
          </p>
          <h3 className="mt-1 flex items-center gap-2 font-display text-xl font-semibold tracking-tight">
            <Building2 className="size-5 text-primary" aria-hidden="true" />
            House Tax Reminders
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Private to you (hidden in Tenant Mode). Track municipal PTIN, due dates, and tax receipts per flat.
          </p>
        </div>
      </div>

      {feedback ? (
        <div className="mt-4">
          <Notice tone="ok">{feedback}</Notice>
        </div>
      ) : null}

      <div className="mt-4 space-y-4">
        {flats.map((f) => {
          const st = evaluateHouseTaxReminder(f, today);
          const badgeClass =
            st.state === "paid"
              ? "bg-sage text-sage-deep"
              : st.state === "overdue"
                ? "bg-destructive/15 text-destructive"
                : st.state === "due-soon"
                  ? "bg-clay/25 text-clay-deep"
                  : "bg-muted text-muted-foreground";
          const badgeText =
            st.state === "paid"
              ? `Paid on ${shortDate(st.paidRecord?.paid_on)}`
              : st.state === "overdue"
                ? `Overdue by ${Math.abs(st.daysLeft)} day${Math.abs(st.daysLeft) === 1 ? "" : "s"}`
                : st.daysLeft === 0
                  ? "Due today"
                  : st.state === "due-soon"
                    ? `Due in ${st.daysLeft} day${st.daysLeft === 1 ? "" : "s"}`
                    : `Due ${shortDate(st.dueDate)}`;

          return (
            <div key={f.id} className="rounded-2xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Flat {f.flat_number}</span>
                    <span className="text-xs text-muted-foreground">· {st.periodLabel}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">House Tax / PTIN:</span>
                    <span className="font-mono font-medium">{st.taxNumber || "Not saved"}</span>
                    {st.taxNumber ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          void navigator.clipboard?.writeText(st.taxNumber ?? "");
                          setCopiedId(f.id);
                          setTimeout(() => setCopiedId((prev) => (prev === f.id ? null : prev)), 2000);
                        }}
                      >
                        {copiedId === f.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        {copiedId === f.id ? "Copied" : "Copy"}
                      </Button>
                    ) : null}
                  </div>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badgeClass}`}>{badgeText}</span>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    Due: <strong className="text-foreground">{shortDate(st.dueDate)}</strong>
                  </span>
                  {st.amount ? (
                    <span>
                      Expected: <strong className="text-foreground">{rupees(st.amount)}</strong>
                    </span>
                  ) : null}
                  {st.paidRecord?.reference ? (
                    <span>
                      Ref: <strong className="font-mono text-foreground">{st.paidRecord.reference}</strong>
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-2">
                  {st.portalUrl ? (
                    <a
                      href={st.portalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-accent"
                    >
                      Portal <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                  {st.state === "paid" ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => void clearPaid(f, st.periodKey)}>
                      Undo paid
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        setPayFor({
                          flat: f,
                          periodKey: st.periodKey,
                          periodLabel: st.periodLabel,
                          defaultAmount: st.amount,
                        })
                      }
                    >
                      <ReceiptText className="size-3.5" />
                      Mark paid
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => setSettingsFor(f)}>
                    <Settings2 className="size-3.5" />
                    Reminder settings
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {settingsFor ? (
        <HouseTaxSettingsModal
          flat={settingsFor}
          onClose={() => setSettingsFor(null)}
          onSaved={async () => {
            setFeedback(`Saved house tax reminder settings for Flat ${settingsFor.flat_number}.`);
            setSettingsFor(null);
            await load();
          }}
        />
      ) : null}

      {payFor ? (
        <HouseTaxPaidModal
          target={payFor}
          onClose={() => setPayFor(null)}
          onSaved={async () => {
            setFeedback(`Recorded ${payFor.periodLabel} house tax payment for Flat ${payFor.flat.flat_number}.`);
            setPayFor(null);
            await load();
          }}
        />
      ) : null}
    </Panel>
  );
}

function HouseTaxSettingsModal({
  flat,
  onClose,
  onSaved,
}: {
  flat: FlatHouseTaxInput;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const initialStatus = evaluateHouseTaxReminder(flat);
  const [taxNumber, setTaxNumber] = useState(flat.house_tax_number ?? "");
  const [cycle, setCycle] = useState<HouseTaxCycle>(initialStatus.cycle);
  const [dueDate, setDueDate] = useState(flat.house_tax_due_date || initialStatus.dueDate);
  const [remindDays, setRemindDays] = useState(String(initialStatus.remindDays));
  const [amount, setAmount] = useState(flat.house_tax_amount ? String(flat.house_tax_amount) : "");
  const [portalUrl, setPortalUrl] = useState(flat.house_tax_portal_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanedPortal = portalUrl.trim();
    if (cleanedPortal && !safeHttpUrl(cleanedPortal)) {
      setError("Portal link must start with https:// or http://");
      return;
    }
    const parsedAmount = amount.trim() ? Number(amount) : null;
    if (parsedAmount !== null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      setError("Enter a valid tax amount.");
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(getFirebaseFirestore(), "flats", flat.id), {
        house_tax_number: taxNumber.trim() || null,
        house_tax_cycle: cycle,
        house_tax_due_date: dueDate || null,
        house_tax_remind_days: Math.max(1, Math.min(90, Number(remindDays) || 15)),
        house_tax_amount: parsedAmount,
        house_tax_portal_url: cleanedPortal || null,
        updated_at: new Date().toISOString(),
      });
      await onSaved();
    } catch {
      setError("Could not save settings. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`House tax settings · Flat ${flat.flat_number}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field
          label="House tax / PTIN number"
          maxLength={40}
          placeholder="e.g. PTIN-1092004512"
          value={taxNumber}
          onChange={(e) => setTaxNumber(e.target.value)}
        />
        <label className="block text-sm">
          <span className="font-medium text-foreground">Billing cycle</span>
          <select
            className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
            value={cycle}
            onChange={(e) => setCycle(e.target.value === "annual" ? "annual" : "half-yearly")}
          >
            <option value="half-yearly">Half-yearly (Apr–Sep H1 &amp; Oct–Mar H2)</option>
            <option value="annual">Annual (April every year)</option>
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Next due date" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <label className="block text-sm">
            <span className="font-medium text-foreground">Remind before due date</span>
            <select
              className="mt-1.5 h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
              value={remindDays}
              onChange={(e) => setRemindDays(e.target.value)}
            >
              <option value="7">7 days before</option>
              <option value="15">15 days before</option>
              <option value="30">30 days before</option>
            </select>
          </label>
        </div>
        <Field
          label="Estimated / last tax amount (optional)"
          type="number"
          min={0}
          step="1"
          placeholder="e.g. 3200"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Field
          label="Municipality portal URL (optional)"
          type="url"
          placeholder="https://ghmc.gov.in"
          value={portalUrl}
          onChange={(e) => setPortalUrl(e.target.value)}
        />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save reminder"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function HouseTaxPaidModal({
  target,
  onClose,
  onSaved,
}: {
  target: { flat: FlatHouseTaxInput; periodKey: string; periodLabel: string; defaultAmount: number | null };
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [paidOn, setPaidOn] = useState(societyDate());
  const [amount, setAmount] = useState(target.defaultAmount ? String(target.defaultAmount) : "");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const parsedAmount = amount.trim() ? Number(amount) : null;
    if (parsedAmount !== null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      setError("Enter a valid amount.");
      return;
    }
    setBusy(true);
    try {
      const existing = normalizePaidCycles(target.flat.house_tax_paid_cycles);
      const next = {
        ...existing,
        [target.periodKey]: {
          paid_on: paidOn,
          amount: parsedAmount,
          reference: reference.trim() || null,
        },
      };
      await updateDoc(doc(getFirebaseFirestore(), "flats", target.flat.id), {
        house_tax_paid_cycles: next,
        ...(parsedAmount !== null && !target.flat.house_tax_amount ? { house_tax_amount: parsedAmount } : {}),
        updated_at: new Date().toISOString(),
      });
      await onSaved();
    } catch {
      setError("Could not record payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Mark house tax paid · Flat ${target.flat.flat_number}`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">{target.periodLabel}</p>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <Field label="Paid date" type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        <Field label="Amount paid (₹)" type="number" min={0} step="1" placeholder="e.g. 3200" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Field label="Receipt / challan number (optional)" maxLength={60} placeholder="e.g. GHMC-2026-4412" value={reference} onChange={(e) => setReference(e.target.value)} />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save payment"}</Button>
        </div>
      </form>
    </Modal>
  );
}
