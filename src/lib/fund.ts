import { supabase } from "@/integrations/supabase/client";

import { fyMonths, fyRange } from "./format";

export type FundSummary = { opening: number; received: number; spent: number; balance: number };

/** Corporate Fund for one financial year: opening + received − spent. */
export async function loadFund(fy: number): Promise<FundSummary> {
  const { from, to } = fyRange(fy);
  const [{ data: row }, { data: pays }, { data: exps }] = await Promise.all([
    supabase.from("fund_years").select("opening_balance").eq("fy_start", fy).maybeSingle(),
    supabase
      .from("payments")
      .select("amount")
      .eq("status", "confirmed")
      .gte("paid_on", from)
      .lt("paid_on", to),
    supabase.from("expenses").select("amount").in("expense_month", fyMonths(fy)),
  ]);
  const opening = Number(row?.opening_balance ?? 0);
  const received = (pays ?? []).reduce((t, p) => t + Number(p.amount), 0);
  const spent = (exps ?? []).reduce((t, e) => t + Number(e.amount), 0);
  return { opening, received, spent, balance: opening + received - spent };
}
