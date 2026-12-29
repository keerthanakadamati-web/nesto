import { PageLoader } from "@/components/page-loader";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ClayButton,
  Field,
  Notice,
  PageHero,
  Panel,
  QuietButton,
  Tile,
} from "@/components/app-ui";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { fyLabel, fyStartOf, fyRange, rupees, shortDate } from "@/lib/format";
import { type FundSummary, loadFund } from "@/lib/fund";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { societyFundYearRef } from "@/lib/society-db";
import { canConfirmPayments, isCommittee } from "@/lib/permissions";
import { saveAdministrativeChange } from "@/lib/approval";
import { rateForMonth } from "@/lib/billing-config";
import { loadBillingConfiguration } from "@/lib/configuration";
import { clampAccountingFy, MIN_ACCOUNTING_FY, societyDate } from "@/lib/accounting-date";

export const Route = createFileRoute("/_authenticated/fund")({
  head: () => ({
    meta: [
      { title: "Corpus Fund — SadanCloud" },
      { name: "description", content: "Opening balance, money received, money spent and current balance." },
      { property: "og:title", content: "Corpus Fund — SadanCloud" },
      { property: "og:description", content: "Society fund balance for the committee." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FundPage,
});

function FundPage() {
  const navigate = useNavigate();
  const { role } = useSessionRole();
  const writable = canConfirmPayments(role);
  const [ready, setReady] = useState(false);
  const [yearOffset, setYearOffset] = useState(0);
  const [fy, setFy] = useState(fyStartOf());
  const [minFy, setMinFy] = useState(fyStartOf());
  const [currentFy, setCurrentFy] = useState(fyStartOf());
  const [fyMonth, setFyMonth] = useState(4);
  const [loadError, setLoadError] = useState("");
  const loadVersion = useRef(0);
  const [fund, setFund] = useState<FundSummary | null>(null);
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoadError("");
    try {
    const user = await getFirebaseUser();
    const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
    const config = await loadBillingConfiguration(societyId);
    const today = societyDate();
    const clampedOffset = Math.min(0, yearOffset);
    const reference = `${Number(today.slice(0, 4)) + clampedOffset}${today.slice(4)}`;
    const startMonth = rateForMonth(config.rates, reference).fy_start_month;
    const currentYear = fyStartOf(new Date(`${today}T12:00:00`), startMonth);
    const db = getFirebaseFirestore();
    const socSnap = societyId ? await getDoc(doc(db, "societies", societyId)).catch(() => null) : null;
    const createdAt = socSnap?.exists() && typeof socSnap.data()["created_at"] === "string" ? socSnap.data()["created_at"] : null;
    const parsedCreated = createdAt ? new Date(createdAt) : null;
    const onboardFy = parsedCreated && !Number.isNaN(parsedCreated.getTime()) ? fyStartOf(parsedCreated, startMonth) : currentYear;
    const floorFy = Math.max(MIN_ACCOUNTING_FY, Math.min(onboardFy, currentYear));
    const rawSelectedYear = fyStartOf(new Date(`${reference}T12:00:00`), startMonth);
    const selectedYear = Math.max(floorFy, clampAccountingFy(rawSelectedYear, currentYear));
    const f = await loadFund(selectedYear, startMonth, today, societyId);
    if (version !== loadVersion.current) return;
    setFy(selectedYear); setMinFy(floorFy); setCurrentFy(currentYear); setFyMonth(startMonth); setFund(f); setOpening(String(f.opening));
    } catch { if (version === loadVersion.current) setLoadError("Could not load fund records. Please try again."); }
  }, [yearOffset]);

  useEffect(() => {
    let active = true;
    (async () => {
      const user = await getFirebaseUser();
      const uid = user?.uid;
      if (!uid) return;
      const { role: fetchedRole } = await fetchUserRole(uid);
      if (!active) return;
      if (!isCommittee(fetchedRole)) {
        navigate({ to: "/my-flat", replace: true });
        return;
      }
      await load();
      if (active) setReady(true);
    })();
    return () => {
      active = false;
      loadVersion.current++;
    };
  }, [load, navigate]);

  if (loadError) return <main className="p-10"><Notice tone="error">{loadError}</Notice><QuietButton onClick={load}>Retry</QuietButton></main>;
  if (!ready || !fund) return <PageLoader title="Loading Corpus Fund…" subtitle="Calculating current reserves" />;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { getFirebaseUser } = await import("@/integrations/firebase/client");
    const user = await getFirebaseUser();
    const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
    const existingSnap = await getDoc(societyFundYearRef(fy, societyId));
    const { error, pending } = await saveAdministrativeChange(
      { module: "fund_years", action: existingSnap.exists() ? "update" : "create", key: String(fy), values: { opening_balance: Number(opening) || 0 } },
      async () => {
        await setDoc(
          societyFundYearRef(fy, societyId),
          { ...(societyId ? { society_id: societyId } : {}), fy_start: fy, opening_balance: Number(opening) || 0, updated_at: new Date().toISOString() },
          { merge: true },
        );
        return { error: null };
      },
    );
    setBusy(false);
    if (error) {
      setMsg({ tone: "error", text: "Could not save. Please try again." });
      return;
    }
    setMsg({ tone: "ok", text: pending ? "Submitted for President approval." : "Opening balance saved." });
    await load();
  }

  return (
    <main className="min-h-screen px-3 py-4 md:px-10 md:py-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <PageHero
          eyebrow="Finances"
          title="Corpus Fund"
          subtitle={`${fyLabel(fy)} · ${shortDate(fyRange(fy, fyMonth).from)} to ${shortDate(new Date(new Date(`${fyRange(fy, fyMonth).to}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10))}`}
          actions={
            <div className="flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-1">
              <button
                type="button"
                disabled={fy <= minFy}
                onClick={() => setYearOffset((y) => y - 1)}
                className="rounded-full px-2.5 py-1 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-40"
              >
                ‹ Prev
              </button>
              <span className="px-2 text-xs font-bold text-white">{fyLabel(fy)}</span>
              <button
                type="button"
                disabled={fy >= currentFy}
                onClick={() => setYearOffset((y) => Math.min(0, y + 1))}
                className="rounded-full px-2.5 py-1 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-40"
              >
                Next ›
              </button>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Opening balance" value={fund.openingRecorded ? rupees(fund.opening) : "Not recorded"} />
          <Tile label="Money received" value={rupees(fund.received)} tone="sage" />
          <Tile label="Money spent" value={rupees(fund.spent)} tone="clay" />
          <Tile label="Current balance" value={rupees(fund.balance)} />
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Current balance = Opening balance + Money received − Money spent. Money received is
          confirmed maintenance (UPI and cash). Money spent is expenses.
        </p>

        {writable ? <Panel className="mt-6">
          <form onSubmit={save} className="flex flex-wrap items-end gap-3">
            <div className="w-60">
              <Field
                label={`Opening balance for ${fyLabel(fy)}`}
                type="number"
                step="1"
                value={opening}
                required
                onChange={(e) => setOpening(e.target.value)}
              />
            </div>
            <ClayButton type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save opening balance"}
            </ClayButton>
            {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
          </form>
        </Panel> : null}
      </div>
    </main>
  );
}
