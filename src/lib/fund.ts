import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";

import { fyRange } from "./format";
import { expenseAccountingMonth, societyDate } from "./accounting-date";
import { societyFundYearRef } from "./society-db";
import { belongsToSociety } from "./society-scope";

export type FundSummary = { opening: number; received: number; spent: number; balance: number; openingRecorded: boolean; asOf: string };

/** Corpus Fund for one financial year: opening + received − spent. */
export async function loadFund(
  fy: number,
  startMonth = 4,
  asOf = societyDate(),
  societyId?: string | null,
): Promise<FundSummary> {
  const { from, to } = fyRange(fy, startMonth);
  const db = getFirebaseFirestore();
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) {
    return { opening: 0, received: 0, spent: 0, balance: 0, openingRecorded: false, asOf };
  }
  const allowLegacy = sid === "s1";
  const [scopedOpeningSnap, legacyOpeningSnap, paymentSnap, expenseSnap] = await Promise.all([
    getDoc(societyFundYearRef(fy, sid)),
    allowLegacy ? getDoc(doc(db, "fund_years", String(fy))) : Promise.resolve(null),
    getDocs(query(collection(db, "payments"), where("society_id", "==", sid))),
    getDocs(query(collection(db, "expenses"), where("society_id", "==", sid))),
  ]);
  const openingSnap = scopedOpeningSnap?.exists() ? scopedOpeningSnap : legacyOpeningSnap;
  const pays = paymentSnap.docs
    .map((d) => d.data())
    .filter((p) => {
      if (p["status"] !== "confirmed") return false;
      if (!belongsToSociety(p["society_id"], sid)) return false;
      const paidOn = String(p["paid_on"] ?? "");
      return paidOn >= from && paidOn < to && paidOn <= asOf;
    });
  const exps = expenseSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        society_id: data["society_id"],
        amount: Number(data["amount"] ?? 0),
        expense_month: typeof data["expense_month"] === "string" ? data["expense_month"] : null,
        expense_date: String(data["expense_date"] ?? ""),
      };
    })
    .filter((e) => {
      if (!belongsToSociety(e.society_id, societyId)) return false;
      const month = expenseAccountingMonth(e);
      return month >= from.slice(0, 7) && month < to.slice(0, 7) && month <= asOf.slice(0, 7);
    });
  const opening = openingSnap?.exists() ? Number(openingSnap.data()["opening_balance"] ?? 0) : 0;
  const received = pays.reduce((t, p) => t + Number(p["amount"] ?? 0), 0);
  const spent = exps.reduce((t, e) => t + Number(e.amount), 0);
  return { opening, received, spent, balance: opening + received - spent, openingRecorded: Boolean(openingSnap?.exists()), asOf };
}
