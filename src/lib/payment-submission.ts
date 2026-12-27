import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { societyDate } from "@/lib/accounting-date";
import { loadBillingConfiguration } from "@/lib/configuration";
import type { Json } from "@/lib/db-types";
import { currentMonthLabel, rupees } from "@/lib/format";
import { maintenanceStatement } from "@/lib/maintenance";
import { canConfirmPayments, canWriteLive } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { safeSessionGet, safeSessionSet } from "@/lib/safe-storage";
import { fetchUserRole } from "@/lib/session";

export type PaymentScope = "current" | "previous" | "both" | "other";

export type ExistingPaymentCheck = {
  flat_id: string;
  amount: number;
  status: string;
  paid_on: string;
  month_covered: string;
  reference: string | null;
};

/** Classify whether a payment label targets present month, previous dues, or both. */
export function classifyPaymentScope(monthCovered: string, currentLabel: string): PaymentScope {
  const m = monthCovered.trim().toLowerCase();
  const curr = currentLabel.trim().toLowerCase();
  if (!m) return "current";
  const hasPrev = m.includes("previous") || m.includes("arrear");
  const hasCurr = Boolean(curr) && m.includes(curr) && !m.includes(`before ${curr}`);
  if (hasPrev && hasCurr) return "both";
  if (hasPrev) return "previous";
  if (hasCurr) return "current";
  return "other";
}

/** Reject duplicate/double submissions against existing pending or confirmed payments. */
export function findDuplicatePaymentError(params: {
  existingPayments: ExistingPaymentCheck[];
  flatId: string;
  monthCovered: string;
  method?: string | undefined;
  reference?: string | null | undefined;
  currentLabel: string;
  currentOutstanding?: number | null | undefined;
  previousOutstanding?: number | null | undefined;
}): string | null {
  const {
    existingPayments,
    flatId,
    monthCovered,
    method,
    reference,
    currentLabel,
    currentOutstanding,
    previousOutstanding,
  } = params;

  const activePayments = existingPayments.filter(
    (p) => p.status === "pending" || p.status === "confirmed",
  );

  const normalizedRef = (reference ?? "").trim().toUpperCase();
  if (method === "upi" && normalizedRef) {
    const dupRef = activePayments.find(
      (p) => (p.reference ?? "").trim().toUpperCase() === normalizedRef,
    );
    if (dupRef) {
      return `Transaction ID ${reference?.trim()} has already been submitted.`;
    }
  }

  if (!flatId) return null;

  const flatActive = activePayments.filter((p) => p.flat_id === flatId);
  const targetScope = classifyPaymentScope(monthCovered, currentLabel);
  const normalizedTargetLabel = monthCovered.trim().toLowerCase();

  for (const existing of flatActive) {
    if (existing.status !== "pending") continue;
    const existingScope = classifyPaymentScope(existing.month_covered, currentLabel);
    const sameOther =
      targetScope === "other" &&
      existingScope === "other" &&
      existing.month_covered.trim().toLowerCase() === normalizedTargetLabel;
    const conflicts =
      targetScope === "both" ||
      existingScope === "both" ||
      (targetScope === existingScope && targetScope !== "other") ||
      sameOther;
    if (conflicts) {
      return `A payment of ${rupees(existing.amount)} for ${existing.month_covered || currentLabel} is already waiting for confirmation.`;
    }
  }

  if (
    (targetScope === "current" || targetScope === "both") &&
    typeof currentOutstanding === "number" &&
    currentOutstanding <= 0
  ) {
    return `Maintenance for ${currentLabel} is already paid. Duplicate payment for the present month is not allowed.`;
  }

  if (
    targetScope === "previous" &&
    typeof previousOutstanding === "number" &&
    previousOutstanding <= 0
  ) {
    return "There are no previous month dues pending for this flat.";
  }

  return null;
}

/** Keep an uncertain submission's identity across closing/reopening a form. */
export async function submitPayment(values: Record<string, Json | undefined>, cashReviewed = false) {
  try {
    const user = await getFirebaseUser();
    if (!user) return { error: { message: "Please sign in again." }, pending: false };
    const payload: Record<string, Json> = {};
    for (const key of ["flat_id", "society_id", "amount", "method", "status", "paid_on", "month_covered", "reference", "notes"]) {
      const value = values[key];
      if (value !== undefined) payload[key] = value;
    }
    const storageKey = `payment-request:${user.uid}:${JSON.stringify(payload)}:${cashReviewed}`;
    const requestId = safeSessionGet(storageKey) ?? crypto.randomUUID();
    safeSessionSet(storageKey, requestId);

    const db = getFirebaseFirestore();
    const payRef = doc(db, "payments", requestId);
    const existing = await getDoc(payRef).catch(() => null);
    if (existing?.exists()) {
      const existingStatus = existing.data()["status"];
      return { error: null, pending: existingStatus === "pending", paymentId: requestId };
    }

    const { role, societyId } = await fetchUserRole(user.uid);
    const flatId = typeof payload["flat_id"] === "string" ? payload["flat_id"] : "";
    const flatSnap = flatId
      ? await getDoc(doc(db, "flats", flatId)).catch(() => null)
      : null;
    const flatData = flatSnap?.exists?.() ? flatSnap.data() : undefined;
    let effectiveSocietyId =
      typeof payload["society_id"] === "string" && payload["society_id"].trim()
        ? payload["society_id"].trim()
        : societyId;
    if (!effectiveSocietyId) {
      const flatSoc = flatData?.["society_id"];
      if (typeof flatSoc === "string" && flatSoc.trim()) effectiveSocietyId = flatSoc.trim();
    }

    if (effectiveSocietyId && flatId) {
      const [socPaySnap, config] = await Promise.all([
        getDocs(query(collection(db, "payments"), where("society_id", "==", effectiveSocietyId))).catch(() => null),
        loadBillingConfiguration(effectiveSocietyId).catch(() => ({ rates: [], bills: [] })),
      ]);
      const existingPayments: ExistingPaymentCheck[] = (socPaySnap?.docs ?? []).map((d) => {
        const data = d.data();
        return {
          flat_id: String(data["flat_id"] ?? ""),
          amount: Number(data["amount"] ?? 0),
          status: String(data["status"] ?? "pending"),
          paid_on: String(data["paid_on"] ?? ""),
          month_covered: String(data["month_covered"] ?? ""),
          reference: typeof data["reference"] === "string" ? data["reference"] : null,
        };
      });

      const billingStart =
        typeof flatData?.["billing_start"] === "string" && flatData["billing_start"].trim()
          ? flatData["billing_start"].trim()
          : null;
      const monthYm = societyDate().slice(0, 7);
      const st = billingStart
        ? maintenanceStatement(
            { id: flatId, billing_start: billingStart },
            existingPayments,
            monthYm,
            config.rates,
            config.bills,
          )
        : null;

      const dupError = findDuplicatePaymentError({
        existingPayments,
        flatId,
        monthCovered: typeof payload["month_covered"] === "string" ? payload["month_covered"] : "",
        method: typeof payload["method"] === "string" ? payload["method"] : undefined,
        reference: typeof payload["reference"] === "string" ? payload["reference"] : null,
        currentLabel: currentMonthLabel(),
        currentOutstanding: st ? st.currentOutstanding : null,
        previousOutstanding: st ? st.previous : null,
      });
      if (dupError) {
        return { error: { message: dupError }, pending: false };
      }
    }
    const isTreasurerOwnFlat =
      role === "treasurer" &&
      Boolean(
        flatData &&
          (flatData["resident_user_id"] === user.uid || flatData["tenant_user_id"] === user.uid),
      );
    const canConfirmNow = role === "admin" || canWriteLive(role) || (canConfirmPayments(role) && !isTreasurerOwnFlat);
    const pending = isTreasurerOwnFlat || !canConfirmNow || payload["status"] === "pending";
    const status = pending ? "pending" : String(payload["status"] ?? "confirmed");
    const requiresPresidentApproval = pending && role === "treasurer";
    const now = new Date().toISOString();
    const receiptNo = `NL-${now.slice(0, 7).replace("-", "")}-${requestId.slice(0, 6).toUpperCase()}`;

    await setDoc(payRef, {
      ...payload,
      ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
      ...(requiresPresidentApproval ? { requires_president_approval: true } : {}),
      status,
      receipt_no: receiptNo,
      cash_reviewed: cashReviewed,
      recorded_by: user.uid,
      created_at: now,
      updated_at: now,
    });
    if (pending) {
      window.dispatchEvent(new Event("approvals-changed"));
      triggerPush({
        eventType: "payment_submitted",
        eventId: requestId,
        societyId: effectiveSocietyId ?? null,
        title: requiresPresidentApproval ? "Treasurer payment to approve" : "Payment to confirm",
        body: requiresPresidentApproval
          ? `₹${Number(payload["amount"] ?? 0)} from Treasurer's flat waiting for President.`
          : `₹${Number(payload["amount"] ?? 0)} waiting for Treasurer.`,
      });
    }
    return { error: null, pending, paymentId: requestId };
  } catch (err) {
    console.error("submitPayment failed:", err);
    const msg = err instanceof Error ? err.message : "";
    if (/permission|insufficient/i.test(msg)) {
      return {
        error: { message: "Permission denied while saving the payment. Please refresh or sign in again." },
        pending: false,
      };
    }
    return { error: { message: "Could not confirm the submission. Retry the same details safely." }, pending: false };
  }
}
/** Screenshots live in month folders: YYYY-MM/<flat_id>/<payment_id>.<ext> */
export function proofFolder(flatId: string, paidOn: string) { return `${paidOn.slice(0, 7)}/${flatId}`; }

export function proofDownloadName(flatNumber: string | undefined, paidOn: string, ext: string) {
  const safeFlat = (flatNumber ?? "flat").trim().replace(/[^a-zA-Z0-9-]+/g, "_") || "flat";
  const safeDate = paidOn.slice(0, 10).replace(/[^0-9-]+/g, "") || "payment";
  return `Payment-Proof-${safeFlat}-${safeDate}.${ext}`;
}

export async function uploadPaymentProof(flatId: string, paidOn: string, paymentId: string, file: File) {
  try {
    const { getStorage, ref, uploadBytes } = await import("firebase/storage");
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `payment-proofs/${proofFolder(flatId, paidOn)}/${paymentId}.${ext}`;
    const contentType = file.type || (ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg");
    await uploadBytes(ref(getStorage(), path), file, { contentType });
    return { error: null };
  } catch (err) {
    return { error: { message: err instanceof Error ? err.message : "Could not upload proof." } };
  }
}

export type LoadedPaymentProof =
  | { status: "ok"; url: string; ext: string; blob?: Blob }
  | { status: "missing" }
  | { status: "error"; message: string };

export async function loadPaymentProof(flatId: string, paidOn: string, paymentId: string): Promise<LoadedPaymentProof> {
  try {
    const { getDownloadURL, getStorage, listAll, ref } = await import("firebase/storage");
    const storage = getStorage();
    const folderRef = ref(storage, `payment-proofs/${proofFolder(flatId, paidOn)}`);
    const listed = await listAll(folderRef);
    const match = listed.items.find((item) => item.name.startsWith(paymentId));
    if (!match) return { status: "missing" };
    const url = await getDownloadURL(match);
    const ext = match.name.split(".").pop()?.toLowerCase() || "jpg";
    return { status: "ok", url, ext };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : "Could not load screenshot." };
  }
}
