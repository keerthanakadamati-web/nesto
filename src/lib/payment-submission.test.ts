import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDocMock, setDocMock, docMock, fetchUserRoleMock, triggerPushMock, getFirebaseUserMock } = vi.hoisted(() => ({
  getDocMock: vi.fn(),
  setDocMock: vi.fn(),
  docMock: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  fetchUserRoleMock: vi.fn(),
  triggerPushMock: vi.fn(),
  getFirebaseUserMock: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  doc: docMock,
  getDoc: getDocMock,
  setDoc: setDocMock,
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

import { submitPayment } from "./payment-submission";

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

  it("forces Treasurer own-flat payment to pending with requires_president_approval even if status=confirmed", async () => {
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
    expect(res.pending).toBe(true);
    const written = setDocMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(written["status"]).toBe("pending");
    expect(written["requires_president_approval"]).toBe(true);
    expect(triggerPushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "payment_submitted",
        title: "Treasurer payment to approve",
      }),
    );
  });
});
