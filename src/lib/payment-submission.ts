import { doc, getDoc, setDoc } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import type { Json } from "@/lib/db-types";
import { canConfirmPayments, canWriteLive } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { fetchUserRole } from "@/lib/session";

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
    const requestId = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
    sessionStorage.setItem(storageKey, requestId);

    const db = getFirebaseFirestore();
    const payRef = doc(db, "payments", requestId);
    const existing = await getDoc(payRef).catch(() => null);
    if (existing?.exists()) {
      const existingStatus = existing.data()["status"];
      return { error: null, pending: existingStatus === "pending", paymentId: requestId };
    }

    const { role, societyId } = await fetchUserRole(user.uid);
    let effectiveSocietyId =
      typeof payload["society_id"] === "string" && payload["society_id"].trim()
        ? payload["society_id"].trim()
        : societyId;
    if (!effectiveSocietyId && typeof payload["flat_id"] === "string" && payload["flat_id"]) {
      const flatSnap = await getDoc(doc(db, "flats", payload["flat_id"])).catch(() => null);
      const flatSoc = flatSnap?.data()?.["society_id"];
      if (typeof flatSoc === "string" && flatSoc.trim()) effectiveSocietyId = flatSoc.trim();
    }
    const canConfirmNow = canWriteLive(role) || canConfirmPayments(role);
    const pending = !canConfirmNow || payload["status"] === "pending";
    const status = pending ? "pending" : String(payload["status"] ?? "confirmed");
    const now = new Date().toISOString();
    const receiptNo = `NL-${now.slice(0, 7).replace("-", "")}-${requestId.slice(0, 6).toUpperCase()}`;

    await setDoc(payRef, {
      ...payload,
      ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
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
        title: "Payment to confirm",
        body: `₹${Number(payload["amount"] ?? 0)} waiting for Treasurer.`,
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
    await uploadBytes(ref(getStorage(), path), file, { contentType: file.type });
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
