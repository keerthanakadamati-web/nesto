import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import type { SocietySettingsRow } from "@/lib/db-types";
import { societyCol, societyRateRef, societySettingsRef } from "@/lib/society-db";
import { belongsToSociety } from "@/lib/society-scope";

export type SocietyConfiguration = SocietySettingsRow;

function mapRates(docs: { data: () => Record<string, unknown> }[]) {
  return docs
    .map((d) => {
      const data = d.data();
      return {
        effective_month: String(data["effective_month"] ?? ""),
        monthly_amount: Number(data["monthly_amount"] ?? 0),
        due_day: Number(data["due_day"] ?? 1),
        fy_start_month: Number(data["fy_start_month"] ?? 4),
      };
    })
    .filter((r) => r.effective_month.length >= 7 && r.monthly_amount > 0)
    .sort((a, b) => a.effective_month.localeCompare(b.effective_month));
}

export async function loadBillingConfiguration(societyId?: string | null) {
  const db = getFirebaseFirestore();
  const sid = typeof societyId === "string" ? societyId.trim() : "";
  if (!sid) return { rates: [], bills: [] };
  const allowLegacy = sid === "s1";
  const [scopedRatesSnap, legacyRatesSnap, billsSnap] = await Promise.all([
    getDocs(societyCol("maintenance_rates", sid)),
    allowLegacy ? getDocs(query(collection(db, "maintenance_rates"), where("society_id", "==", sid))) : Promise.resolve(null),
    getDocs(query(collection(db, "maintenance_bills"), where("society_id", "==", sid))),
  ]);
  const scopedRates = scopedRatesSnap ? mapRates(scopedRatesSnap.docs) : [];
  const legacyRates = legacyRatesSnap
    ? mapRates(legacyRatesSnap.docs.filter((d) => belongsToSociety(d.data()["society_id"], sid)))
    : [];
  const rates = scopedRates.length > 0 ? scopedRates : legacyRates;
  const bills = billsSnap.docs
    .filter((d) => belongsToSociety(d.data()["society_id"], sid))
    .map((d) => {
      const data = d.data();
      return {
        flat_id: String(data["flat_id"] ?? ""),
        bill_month: String(data["bill_month"] ?? ""),
        amount: Number(data["amount"] ?? 0),
        due_date: String(data["due_date"] ?? ""),
      };
    });
  return { rates, bills };
}

export async function loadSocietySettings(societyId?: string | null): Promise<Record<string, unknown> | null> {
  if (societyId) {
    const scoped = await getDoc(societySettingsRef(societyId));
    if (scoped.exists()) return scoped.data();
    if (societyId !== "s1") return null;
  }
  const legacy = await getDoc(doc(getFirebaseFirestore(), "society_settings", "current"));
  return legacy.exists() ? legacy.data() : null;
}

export async function saveSocietySettings(
  values: Record<string, unknown>,
  societyId?: string | null,
): Promise<void> {
  const payload = { ...values, updated_at: new Date().toISOString() };
  await setDoc(societySettingsRef(societyId), payload, { merge: true });
}

export async function upsertMaintenanceRate(
  effectiveMonth: string,
  rate: { monthly_amount: number; due_day: number; fy_start_month: number },
  societyId?: string | null,
) {
  const ym = effectiveMonth.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(ym)) return;
  await setDoc(
    societyRateRef(ym, societyId),
    {
      ...(societyId ? { society_id: societyId } : {}),
      effective_month: `${ym}-01`,
      monthly_amount: rate.monthly_amount,
      due_day: rate.due_day,
      fy_start_month: rate.fy_start_month,
      updated_at: new Date().toISOString(),
    },
    { merge: true },
  );
}