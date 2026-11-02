import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

/** Keep an uncertain submission's identity across closing/reopening a form. */
export async function submitPayment(values: Record<string, Json | undefined>, cashReviewed = false) {
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return { error: { message: "Please sign in again." }, pending: false };
    const payload: Record<string, Json> = {};
    for (const key of ["flat_id", "amount", "method", "status", "paid_on", "month_covered", "reference", "notes"]) {
      const value = values[key];
      if (value !== undefined) payload[key] = value;
    }
    const storageKey = `payment-request:${data.user.id}:${JSON.stringify(payload)}:${cashReviewed}`;
    const requestId = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
    sessionStorage.setItem(storageKey, requestId);
    const result = await supabase.rpc("submit_payment", { _request: requestId, _values: payload, _cash_reviewed: cashReviewed });
    if (result.error) return { error: result.error, pending: false };
    const pending = typeof result.data === "object" && result.data !== null && !Array.isArray(result.data) && result.data['pending'] === true;
    if (pending) window.dispatchEvent(new Event("approvals-changed"));
    // Keep the successful identity too: repeated clicks/reopens replay, never insert twice.
    return { error: null, pending };
  } catch {
    return { error: { message: "Could not confirm the submission. Retry the same details safely." }, pending: false };
  }
}