// Reads text from a UPI payment screenshot on the user's phone (free, no AI credits).
export type ScanResult = {
  utr: string | null;
  month: { year: number; month: number } | null; // month 1-12
  date: string | null; // YYYY-MM-DD of the top-most date
  success: boolean;
  failed: boolean;
  payeeMatch: boolean;
  upiIdMatch: boolean;
  amountMatch: boolean;
  detectedAmount: number | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function extractAmounts(text: string): { amounts: number[]; fallbackAmounts: number[] } {
  const amounts: number[] = [];
  const fallbackAmounts: number[] = [];
  // Currency-prefixed amounts (₹1,500 / Rs. 1500 / INR 1,500.00; OCR sometimes reads ₹ as Z)
  for (const m of text.matchAll(/(?:₹|rs\.?|inr|z)\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi)) {
    const val = Number(m[1]?.replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0 && val < 10_000_000) amounts.push(val);
  }
  // Also match standalone comma-formatted amounts like 1,500 or 12,000.00
  for (const m of text.matchAll(/\b([0-9]{1,2}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?)\b/g)) {
    const raw = m[1] ?? "";
    const val = Number(raw.replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0 && val < 10_000_000) amounts.push(val);
    // OCR on dark-mode PhonePe/GPay sometimes misreads ₹ as 2, 3, or 7 (e.g. "₹1,500" -> "21,500").
    const prefix = text.slice(Math.max(0, (m.index ?? 0) - 5), m.index ?? 0);
    if (!/(?:₹|rs\.?|inr)\s*$/i.test(prefix) && /^[237][1-9],[0-9]{3}/.test(raw)) {
      const stripped = Number(raw.slice(1).replace(/,/g, ""));
      if (Number.isFinite(stripped) && stripped > 0) fallbackAmounts.push(stripped);
    }
  }
  return { amounts: [...new Set(amounts)], fallbackAmounts: [...new Set(fallbackAmounts)] };
}

export function parsePaymentText(
  raw: string,
  payee: { upiId: string; name: string; expectedAmount?: number },
): ScanResult {
  const text = raw.replace(/\s+/g, " ");
  const low = text.toLowerCase();
  // Transaction ID first (PhonePe "Transaction ID T...", GPay "UPI transaction ID 6332..."); UTR only as fallback.
  let utr: string | null = null;
  const upiTxn = text.match(/(?:upi\s*transaction\s*id|phonepe\s*transaction\s*id|transaction\s*id|txn\s*id|transaction\s*no\.?)\s*[:#-]?\s*([A-Z0-9]{10,35})/i);
  if (upiTxn?.[1] && /\d{6}/.test(upiTxn[1])) utr = upiTxn[1].toUpperCase();
  else {
    const t = text.match(/\bT\d{15,30}\b/);
    if (t) utr = t[0];
    else {
      const labelled = text.match(/(?:utr|upi\s*ref(?:erence)?(?:\s*no\.?)?|ref(?:erence)?\s*(?:no|number)\.?)[^0-9]{0,15}(\d{12})/i);
      if (labelled?.[1]) utr = labelled[1];
      else { const any = text.match(/(?<!\d)\d{12}(?!\d)/); if (any) utr = any[0]; }
    }
  }
  // Date: use the first (top-most) date shown on the screenshot.
  const found: { at: number; m: { year: number; month: number }; d: number }[] = [];
  for (const x of low.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s*(20\d{2})/g)) if (x[2] && x[3]) found.push({ at: x.index ?? 0, m: { year: Number(x[3]), month: MONTHS.indexOf(x[2]) + 1 }, d: Number(x[1]) });
  for (const x of low.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{1,2}),?\s*(20\d{2})/g)) if (x[1] && x[2] && x[3]) found.push({ at: x.index ?? 0, m: { year: Number(x[3]), month: MONTHS.indexOf(x[1]) + 1 }, d: Number(x[2]) });
  for (const x of low.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/g)) if (x[1] && x[2] && x[3]) found.push({ at: x.index ?? 0, m: { year: Number(x[3]), month: Number(x[2]) }, d: Number(x[1]) });
  for (const x of low.matchAll(/\b(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})\b/g)) if (x[1] && x[2] && x[3]) found.push({ at: x.index ?? 0, m: { year: Number(x[1]), month: Number(x[2]) }, d: Number(x[3]) });
  found.sort((a, b) => a.at - b.at);
  const top = found[0];
  const month: ScanResult["month"] = top?.m ?? null;
  const date = top && top.d >= 1 && top.d <= 31 && top.m.month >= 1 && top.m.month <= 12
    ? `${top.m.year}-${String(top.m.month).padStart(2, "0")}-${String(top.d).padStart(2, "0")}` : null;
  const failed = /\b(failed|declined|cancelled|pending|processing)\b/.test(low);
  const success = /(successful|success|completed|paid to|money sent|sent successfully|paid)/.test(low);

  const compact = low.replace(/\s/g, "");
  const id = payee.upiId.toLowerCase().trim();
  const [idUser, idBank] = id.split("@");
  const last4 = idUser && idUser.length >= 4 ? idUser.slice(-4) : "";
  // Matches full UPI ID (9441028021@ybl), GPay masked UPI (••••••8021@ybl), or PhonePe masked phone (•8021) + banking name.
  const exactUpi = !!id && compact.includes(id);
  const maskedGpayUpi = !!idBank && !!last4 && new RegExp(`${last4}@${idBank.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(compact);
  const words = payee.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
  const nameMatches = words.length > 0 && words.filter((w) => low.includes(w)).length >= Math.min(2, words.length);
  const upiIdMatch = exactUpi || maskedGpayUpi || (nameMatches && (!last4 || compact.includes(last4)));
  const payeeMatch = exactUpi || maskedGpayUpi || nameMatches;

  const { amounts, fallbackAmounts } = extractAmounts(text);
  const expected = payee.expectedAmount;
  const directMatch = !expected || expected <= 0 ? true : amounts.some((a) => Math.abs(a - expected) < 0.01);
  const fallbackMatch = !directMatch && !!expected && expected > 0 && fallbackAmounts.some((a) => Math.abs(a - expected) < 0.01);
  const amountMatch = directMatch || fallbackMatch;
  const detectedAmount = fallbackMatch && expected ? expected : (amounts[0] ?? null);

  return { utr, month, date, success, failed, payeeMatch, upiIdMatch, amountMatch, detectedAmount };
}

async function preprocessForOcr(
  file: File,
  mode: "auto" | "original" = "auto",
): Promise<File | HTMLCanvasElement> {
  if (typeof document === "undefined" || typeof Image === "undefined") return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = img.width > 0 && img.width < 1200 ? Math.min(2, 1200 / img.width) : 1;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    if (mode === "original") return canvas;
    const frame = ctx.getImageData(0, 0, w, h);
    const data = frame.data;
    let lumSum = 0;
    const step = Math.max(4, Math.floor(data.length / 4000) * 4);
    let samples = 0;
    for (let i = 0; i < data.length; i += step) {
      lumSum += 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
      samples++;
    }
    const isDark = samples > 0 && lumSum / samples < 128;
    if (isDark) {
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
        const inv = 255 - lum;
        // Stretch contrast so dark-green headers and dark backgrounds become pure white, and light text becomes crisp black.
        const stretched = inv <= 85 ? 0 : inv >= 150 ? 255 : Math.round(((inv - 85) / 65) * 255);
        data[i] = stretched;
        data[i + 1] = stretched;
        data[i + 2] = stretched;
      }
      ctx.putImageData(frame, 0, 0);
    }
    return canvas;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function scanPaymentScreenshot(
  file: File,
  payee: { upiId: string; name: string; expectedAmount?: number },
): Promise<ScanResult> {
  const { recognize } = await import("tesseract.js");
  const source = await preprocessForOcr(file, "auto");
  const res = await recognize(source, "eng");
  const first = parsePaymentText(res.data.text, payee);
  if (first.date && first.utr && first.amountMatch && first.upiIdMatch) {
    return first;
  }
  const fallbackSource = await preprocessForOcr(file, "original");
  const res2 = await recognize(fallbackSource, "eng");
  return parsePaymentText(`${res.data.text}\n${res2.data.text}`, payee);
}
