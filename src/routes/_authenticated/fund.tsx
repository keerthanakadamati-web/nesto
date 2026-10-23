import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import {
  ClayButton,
  Eyebrow,
  Field,
  Notice,
  Panel,
  QuietButton,
  Tile,
} from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { fyLabel, fyStartOf, rupees } from "@/lib/format";
import { type FundSummary, loadFund } from "@/lib/fund";
import { useSessionRole } from "@/lib/session";
import { canSubmitChanges } from "@/lib/permissions";
import { saveAdministrativeChange } from "@/lib/approval";

export const Route = createFileRoute("/_authenticated/fund")({
  head: () => ({
    meta: [
      { title: "Corporate Fund — NestLedger" },
      { name: "description", content: "Opening balance, money received, money spent and current balance." },
      { property: "og:title", content: "Corporate Fund — NestLedger" },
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
  const writable = canSubmitChanges(role);
  const [ready, setReady] = useState(false);
  const [fy, setFy] = useState(fyStartOf());
  const [fund, setFund] = useState<FundSummary | null>(null);
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    const f = await loadFund(fy);
    setFund(f);
    setOpening(String(f.opening));
  }, [fy]);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return;
      const { data: allowed } = await supabase.rpc("has_permission", { _permission: "finance.read" });
      if (!active) return;
      if (!allowed) {
        navigate({ to: "/my-flat", replace: true });
        return;
      }
      await load();
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [load, navigate]);

  if (!ready || !fund) return <main className="p-10 text-muted-foreground">Loading fund…</main>;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { data: existing } = await supabase.from("fund_years").select("fy_start").eq("fy_start", fy).maybeSingle();
    const { error, pending } = await saveAdministrativeChange({ module: "fund_years", action: existing ? "update" : "create", key: String(fy), values: { opening_balance: Number(opening) || 0 } }, () => supabase
      .from("fund_years")
      .upsert({ fy_start: fy, opening_balance: Number(opening) || 0, updated_at: new Date().toISOString() }));
    setBusy(false);
    if (error) {
      setMsg({ tone: "error", text: "Could not save. Please try again." });
      return;
    }
    setMsg({ tone: "ok", text: pending ? "Submitted for President approval." : "Opening balance saved." });
    await load();
  }

  return (
    <main className="min-h-screen px-4 py-8 md:px-10">
      <div className="mx-auto max-w-4xl">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>Committee only</Eyebrow>
            <h1 className="font-display text-4xl font-bold tracking-tight">Corporate Fund</h1>
          </div>
          <Link to="/dashboard">
            <QuietButton>Back to dashboard</QuietButton>
          </Link>
        </header>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <QuietButton onClick={() => setFy(fy - 1)}>‹ Previous year</QuietButton>
          <p className="font-display text-xl font-semibold">{fyLabel(fy)}</p>
          <QuietButton onClick={() => setFy(fy + 1)}>Next year ›</QuietButton>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          1 April {fy} to 31 March {fy + 1}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Tile label="Opening balance" value={rupees(fund.opening)} />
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
