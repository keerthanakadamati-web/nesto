// Reads text from a UPI payment screenshot on the user's phone (free, no AI credits).
export type ScanResult = {
  utr: string | null;
  month: { year: number; month: number } | null; // month 1-12
  success: boolean;
  failed: boolean;
  payeeMatch: boolean;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parsePaymentText(raw: string, payee: { upiId: string; name: string }): ScanResult {
  const text = raw.replace(/\s+/g, " ");
  const low = text.toLowerCase();
  let utr: string | null = null;
  const labelled = text.match(/(?:utr|upi\s*ref(?:erence)?(?:\s*no\.?)?|upi\s*transaction\s*id|ref(?:erence)?\s*(?:no|number)\.?)[^0-9]{0,15}(\d{12})/i);
  if (labelled?.[1]) utr = labelled[1];
  else {
    const any = text.match(/(?<!\d)\d{12}(?!\d)/);
    if (any) utr = any[0];
  }
  let month: ScanResult["month"] = null;
  const named = low.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s*(20\d{2})/) ;
  const named2 = low.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{1,2}),?\s*(20\d{2})/);
  const numeric = low.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/);
  if (named?.[2] && named[3]) month = { year: Number(named[3]), month: MONTHS.indexOf(named[2]) + 1 };
  else if (named2?.[1] && named2[3]) month = { year: Number(named2[3]), month: MONTHS.indexOf(named2[1]) + 1 };
  else if (numeric?.[2] && numeric[3]) month = { year: Number(numeric[3]), month: Number(numeric[2]) };
  const failed = /\b(failed|declined|cancelled|pending|processing)\b/.test(low);
  const success = /(successful|success|completed|paid to|money sent|sent successfully|paid)/.test(low);
  const id = payee.upiId.toLowerCase().trim();
  const words = payee.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
  const payeeMatch = (!!id && low.replace(/\s/g, "").includes(id)) || words.some((w) => low.includes(w));
  return { utr, month, success, failed, payeeMatch };
}

export async function scanPaymentScreenshot(file: File, payee: { upiId: string; name: string }): Promise<ScanResult> {
  const { recognize } = await import("tesseract.js");
  const res = await recognize(file, "eng");
  return parsePaymentText(res.data.text, payee);
}
