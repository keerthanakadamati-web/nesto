import { collection, getDocs } from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import type { SocietySettingsRow } from "@/lib/db-types";

export type SocietyConfiguration = SocietySettingsRow;

export async function loadBillingConfiguration() {
  const db = getFirebaseFirestore();
  const [ratesSnap, billsSnap] = await Promise.all([
    getDocs(collection(db, "maintenance_rates")),
    getDocs(collection(db, "maintenance_bills")),
  ]);
  const rates = ratesSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        effective_month: String(data["effective_month"] ?? ""),
        monthly_amount: Number(data["monthly_amount"] ?? 0),
        due_day: Number(data["due_day"] ?? 1),
        fy_start_month: Number(data["fy_start_month"] ?? 4),
      };
    })
    .sort((a, b) => a.effective_month.localeCompare(b.effective_month));
  const bills = billsSnap.docs.map((d) => {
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