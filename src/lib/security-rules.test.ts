import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const firestoreRules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
const storageRules = readFileSync(resolve(process.cwd(), "storage.rules"), "utf8");

describe("firestore.rules hardening", () => {
  it("does not allow unscoped president writes on /profiles/{userId}", () => {
    const profileBlock = firestoreRules.match(/match \/profiles\/\{userId\} \{[\s\S]*?\n    \}/)?.[0] ?? "";
    expect(profileBlock).toBeTruthy();
    expect(profileBlock).not.toContain("hasRole('president')");
  });

  it("removes the permissive society subcollection catch-all wildcard", () => {
    expect(firestoreRules).not.toContain("match /{subcol}/{docId}");
  });

  it("requires isPaymentApprover or pending + flat-member validation when creating payments", () => {
    expect(firestoreRules).toContain("function isPaymentApprover()");
    const rootPayments = firestoreRules.match(/match \/payments\/\{docId\} \{[\s\S]*?\n    \}/)?.[0] ?? "";
    expect(rootPayments).toContain("isPaymentApprover()");
    expect(rootPayments).toContain("request.resource.data.get('status', '') == 'pending'");
    expect(rootPayments).toContain("request.resource.data.get('recorded_by', '') == request.auth.uid");
  });

  it("restricts resident updates on flats to safe profile/tax/tenant-unlink keys", () => {
    expect(firestoreRules).toContain("function isResidentEditableFlatUpdate(resData, reqData)");
    expect(firestoreRules).toContain("isResidentEditableFlatUpdate(resource.data, request.resource.data)");
  });

  it("restricts non-committee updates on complaints to owner reopen requests", () => {
    expect(firestoreRules).toContain("hasOnly(['reopen_requested', 'updated_at'])");
  });
});

describe("storage.rules hardening", () => {
  it("scopes payment-proofs and complaint-photos via Firestore ownership checks instead of global isSignedIn()", () => {
    const paymentBlock = storageRules.match(/match \/payment-proofs[\s\S]*?\n    \}/)?.[0] ?? "";
    const complaintBlock = storageRules.match(/match \/complaint-photos[\s\S]*?\n    \}/)?.[0] ?? "";
    expect(paymentBlock).toContain("flatBelongsToCallerSociety(flatId)");
    expect(complaintBlock).toContain("complaintBelongsToCallerSociety(complaintId)");
    expect(paymentBlock).not.toContain("allow read: if isSignedIn();");
    expect(complaintBlock).not.toContain("allow read: if isSignedIn();");
  });

  it("restricts pilot-acknowledgments reads to the owner or storage admin", () => {
    const pilotBlock = storageRules.match(/match \/pilot-acknowledgments[\s\S]*?\n    \}/)?.[0] ?? "";
    expect(pilotBlock).toContain("isStorageAdmin() || (isSignedIn() && request.auth.uid == userId)");
  });

  it("keeps recurring-documents committee-only under societies/{societyId}", () => {
    expect(storageRules).toContain("!(folder in ['recurring-documents'])");
    expect(storageRules).toContain("match /societies/{societyId}/recurring-documents/{allPaths=**}");
  });
});
