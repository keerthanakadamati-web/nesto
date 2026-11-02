import { jsPDF } from "jspdf";

import { rupees, shortDate } from "./format";

export type ReceiptInput = {
  receiptNo: string;
  flatNumber: string;
  residentName: string;
  amount: number | string;
  method: string;
  paidOn: string;
  monthCovered: string;
  reference?: string | null;
  societyName?: string;
};

export function downloadReceipt(input: ReceiptInput) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const left = 56;
  let y = 80;

  doc.setFont("times", "bold");
  doc.setFontSize(24);
  doc.text(input.societyName || "Labanya Enclave", left, y);

  y += 22;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Maintenance payment receipt", left, y);

  y += 18;
  doc.setDrawColor(150);
  doc.line(left, y, 540, y);

  const rows: Array<[string, string]> = [
    ["Receipt number", input.receiptNo],
    ["Flat number", input.flatNumber],
    ["Resident name", input.residentName],
    ["Amount paid", rupees(input.amount)],
    ["Payment method", input.method === "upi" ? "Online UPI" : "Cash"],
    ["Payment date", shortDate(input.paidOn)],
    ["Declared payment period", input.monthCovered],
  ];
  if (input.reference) rows.push(["Reference", input.reference]);

  y += 32;
  doc.setFontSize(12);
  for (const [label, value] of rows) {
    doc.setFont("helvetica", "normal");
    doc.setTextColor(110);
    doc.text(label, left, y);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(30);
    doc.text(String(value), left + 180, y);
    y += 26;
  }

  y += 10;
  doc.setDrawColor(150);
  doc.line(left, y, 540, y);
  y += 24;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(110);
  doc.text("Thank you. Please keep this receipt for your records.", left, y);

  doc.save(`Receipt-${input.receiptNo}.pdf`);
}
