import { describe, expect, it } from "vitest";
import { parsePaymentText } from "./payment-scan";
const payee = { upiId: "labanya@okaxis", name: "Labanya Enclave" };
describe("parsePaymentText", () => {
  it("reads labelled UTR, month and payee", () => {
    const r = parsePaymentText("Paid successfully to Labanya Enclave 23 Nov 2026, 10:15 am UPI Ref No: 418273649201", payee);
    expect(r.date).toBe("2026-11-23");
    expect(r.utr).toBe("418273649201");
    expect(r.month).toEqual({ year: 2026, month: 11 });
    expect(r.payeeMatch).toBe(true);
    expect(r.success).toBe(true);
  });
  it("prefers Transaction ID over UTR and uses the top date", () => {
    const r = parsePaymentText("10:15 am on 23 Nov 2026 Paid to Labanya Enclave Transaction ID T2611231015123456789 UTR: 418273649201 Debited 01 Oct 2026", payee);
    expect(r.utr).toBe("T2611231015123456789");
    expect(r.month).toEqual({ year: 2026, month: 11 });
  });
  it("reads numeric date and flags failed", () => {
    const r = parsePaymentText("Payment failed 05/10/2026 to someone", payee);
    expect(r.month).toEqual({ year: 2026, month: 10 });
    expect(r.failed).toBe(true);
    expect(r.payeeMatch).toBe(false);
    expect(r.upiIdMatch).toBe(false);
  });
  it("strictly matches committee UPI ID when present", () => {
    const r = parsePaymentText("Paid 2026-11-28 ₹1,500 to labanya@okaxis Transaction ID T261128113000001", { ...payee, expectedAmount: 1500 });
    expect(r.date).toBe("2026-11-28");
    expect(r.upiIdMatch).toBe(true);
    expect(r.amountMatch).toBe(true);
    expect(r.utr).toBe("T261128113000001");
  });
  it("handles PhonePe and GPay Details formats with masked UPI and checks amount", () => {
    const committee = { upiId: "9441028021@ybl", name: "Boorli Bhagya Raju", expectedAmount: 1500 };
    const phonePe = parsePaymentText(
      "Transaction Successful 11:28 am on 28 Nov 2026 Paid to Honey +91 ••••• •8021 ₹1,500 Banking Name : Boorli Bhagya Raju PhonePe Transaction ID T2611281128096842155842 UTR: 406069347756",
      committee,
    );
    expect(phonePe.date).toBe("2026-11-28");
    expect(phonePe.utr).toBe("T2611281128096842155842");
    expect(phonePe.upiIdMatch).toBe(true);
    expect(phonePe.amountMatch).toBe(true);

    const gpayDetails = parsePaymentText(
      "To BOORLI BHAGYA RAJU ₹1,500 Completed 28 Nov 2026, 11:47 am UPI transaction ID 633255788922 To: BOORLI BHAGYA RAJU ••••••8021@ybl on PhonePe",
      committee,
    );
    expect(gpayDetails.date).toBe("2026-11-28");
    expect(gpayDetails.utr).toBe("633255788922");
    expect(gpayDetails.upiIdMatch).toBe(true);
    expect(gpayDetails.amountMatch).toBe(true);

    const wrongAmt = parsePaymentText("Completed 28 Nov 2026 ₹500 to 9441028021@ybl UPI transaction ID 633255788922", committee);
    expect(wrongAmt.amountMatch).toBe(false);
  });
});
