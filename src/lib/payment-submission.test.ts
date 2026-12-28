import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getDocMock,
  setDocMock,
  getDocsMock,
  docMock,
  collectionMock,
  queryMock,
  whereMock,
  fetchUserRoleMock,
  triggerPushMock,
  getFirebaseUserMock,
  loadBillingConfigurationMock,
} = vi.hoisted(() => ({
  getDocMock: vi.fn(),
  setDocMock: vi.fn(),
  getDocsMock: vi.fn(),
  docMock: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  collectionMock: vi.fn((_db: unknown, col: string) => ({ col })),
  queryMock: vi.fn((target: unknown) => target),
  whereMock: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  fetchUserRoleMock: vi.fn(),
  triggerPushMock: vi.fn(),
  getFirebaseUserMock: vi.fn(),
  loadBillingConfigurationMock: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  collection: collectionMock,
  doc: docMock,
  getDoc: getDocMock,
  getDocs: getDocsMock,
  query: queryMock,
  setDoc: setDocMock,
  where: whereMock,
}));

vi.mock("@/lib/configuration", () => ({
  loadBillingConfiguration: loadBillingConfigurationMock,
}));

vi.mock("@/integrations/firebase/client", () => ({
  getFirebaseFirestore: () => ({}),
  getFirebaseUser: getFirebaseUserMock,
}));

vi.mock("@/lib/session", () => ({
  fetchUserRole: fetchUserRoleMock,
}));

vi.mock("@/lib/push-client", () => ({
  triggerPush: triggerPushMock,
}));

import { findDuplicatePaymentError, submitPayment } from "./payment-submission";

describe("submitPayment", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
    });
    getFirebaseUserMock.mockResolvedValue({ uid: "user-1" });
    fetchUserRoleMock.mockResolvedValue({ role: "resident", societyId: "s3" });
    getDocMock.mockResolvedValue({ exists: () => false });
    getDocsMock.mockResolvedValue({ docs: [] });
    loadBillingConfigurationMock.mockResolvedValue({ rates: [], bills: [] });
    setDocMock.mockResolvedValue(undefined);
  });

  it("proceeds with Cash payment creation when pre-check getDoc rejects on missing doc", async () => {
    getDocMock.mockRejectedValueOnce(new Error("Missing or insufficient permissions"));

    const res = await submitPayment({
      flat_id: "flat-1",
      amount: 1500,
      method: "cash",
      status: "pending",
      paid_on: "2026-12-03",
      month_covered: "December 2026",
    });

    expect(res.error).toBeNull();
    expect(res.pending).toBe(true);
    expect(res.paymentId).toBeTruthy();
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const written = setDocMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written["method"]).toBe("cash");
    expect(written["society_id"]).toBe("s3");
    expect(written["status"]).toBe("pending");
  });

  it("proceeds with UPI payment and resolves society_id from flat when user_roles has none", async () => {
    fetchUserRoleMock.mockResolvedValueOnce({ role: "resident", societyId: null });
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ society_id: "s3" }) });

    const res = await submitPayment({
      flat_id: "flat-2",
      amount: 1500,
      method: "upi",
      status: "pending",
      paid_on: "2026-12-03",
      reference: "T2612031234567890",
      month_covered: "December 2026",
    });

    expect(res.error).toBeNull();
    expect(res.pending).toBe(true);
    const written = setDocMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written["method"]).toBe("upi");
    expect(written["reference"]).toBe("T2612031234567890");
    expect(written["society_id"]).toBe("s3");
  });

  it("returns existing payment idempotently on retry", async () => {
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ status: "pending" }) });

    const payload = {
      flat_id: "flat-1",
      society_id: "s3",
      amount: 1500,
      method: "upi",
      status: "pending",
      paid_on: "2026-12-03",
      reference: "UTR123456789012",
    };

    const first = await submitPayment(payload);
    const second = await submitPayment(payload);

    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect(second.paymentId).toBe(first.paymentId);
    expect(setDocMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces clear permission error instead of generic retry message when setDoc fails on permissions", async () => {
    getDocMock.mockResolvedValueOnce({ exists: () => false });
    setDocMock.mockRejectedValueOnce(new Error("FirebaseError: Missing or insufficient permissions."));

    const res = await submitPayment({
      flat_id: "flat-1",
      society_id: "s3",
      amount: 1500,
      method: "cash",
      status: "pending",
      paid_on: "2026-12-03",
    });

    expect(res.error?.message).toMatch(/Permission denied/i);
    expect(res.pending).toBe(false);
  });

  it("allows Treasurer to force-confirm own-flat payment immediately without President approval", async () => {
    getFirebaseUserMock.mockResolvedValueOnce({ uid: "treasurer-1" });
    fetchUserRoleMock.mockResolvedValueOnce({ role: "treasurer", societyId: "s3" });
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ society_id: "s3", resident_user_id: "treasurer-1" }) });

    const res = await submitPayment({
      flat_id: "flat-treasurer",
      society_id: "s3",
      amount: 1500,
      method: "cash",
      status: "confirmed",
      paid_on: "2026-12-04",
    });

    expect(res.error).toBeNull();
    expect(res.pending).toBe(false);
    const written = setDocMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written["status"]).toBe("confirmed");
    expect(written["requires_president_approval"]).toBeUndefined();
    expect(triggerPushMock).not.toHaveBeenCalled();
  });

  it("submits Treasurer own-flat regular payment as pending without requires_president_approval", async () => {
    getFirebaseUserMock.mockResolvedValueOnce({ uid: "treasurer-1" });
    fetchUserRoleMock.mockResolvedValueOnce({ role: "treasurer", societyId: "s3" });
    getDocMock
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ society_id: "s3", resident_user_id: "treasurer-1" }) });

    const res = await submitPayment({
      flat_id: "flat-treasurer",
      society_id: "s3",
      amount: 1500,
      method: "upi",
      status: "pending",
      paid_on: "2026-12-05",
      reference: "T261205999",
    });

    expect(res.error).toBeNull();
    expect(res.pending).toBe(true);
    const written = setDocMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written["status"]).toBe("pending");
    expect(written["requires_president_approval"]).toBeUndefined();
    expect(triggerPushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "payment_submitted",
        title: "Payment to confirm",
      }),
    );
  });

  it("blocks duplicate pending submission for the present month", async () => {
    getDocsMock.mockResolvedValueOnce({
      docs: [
        {
          data: () => ({
            flat_id: "flat-1",
            amount: 1500,
            status: "pending",
            paid_on: "2026-12-21",
            month_covered: "December 2026",
            reference: null,
          }),
        },
      ],
    });

    const res = await submitPayment({
      flat_id: "flat-1",
      society_id: "s3",
      amount: 1500,
      method: "cash",
      status: "pending",
      paid_on: "2026-12-21",
      month_covered: "December 2026",
    });

    expect(res.error?.message).toMatch(/already waiting for confirmation/i);
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it("blocks duplicate UPI reference across existing payments", () => {
    const err = findDuplicatePaymentError({
      existingPayments: [
        {
          flat_id: "flat-9",
          amount: 1500,
          status: "confirmed",
          paid_on: "2026-12-10",
          month_covered: "December 2026",
          reference: "T26121099999",
        },
      ],
      flatId: "flat-1",
      monthCovered: "December 2026",
      method: "upi",
      reference: "t26121099999",
      currentLabel: "December 2026",
      currentOutstanding: 1500,
      previousOutstanding: 0,
    });

    expect(err).toMatch(/already been submitted/i);
  });

  it("blocks double payment when present month is already paid, while allowing previous dues", () => {
    const alreadyPaidErr = findDuplicatePaymentError({
      existingPayments: [],
      flatId: "flat-1",
      monthCovered: "December 2026",
      method: "cash",
      currentLabel: "December 2026",
      currentOutstanding: 0,
      previousOutstanding: 0,
    });
    expect(alreadyPaidErr).toMatch(/already paid/i);

    const prevAllowedErr = findDuplicatePaymentError({
      existingPayments: [
        {
          flat_id: "flat-1",
          amount: 1500,
          status: "pending",
          paid_on: "2026-12-21",
          month_covered: "December 2026",
          reference: null,
        },
      ],
      flatId: "flat-1",
      monthCovered: "Previous dues (before December 2026)",
      method: "cash",
      currentLabel: "December 2026",
      currentOutstanding: 1500,
      previousOutstanding: 3000,
    });
    expect(prevAllowedErr).toBeNull();
  });
});
