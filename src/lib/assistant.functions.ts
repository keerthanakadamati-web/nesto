import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { fsGetDoc, fsListCollection, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { getCloudPlatformAccessToken } from "@/integrations/firebase/admin-rest.server";
import { complaintCategories } from "@/lib/complaint-rules";
import {
  clampAccountingMonth,
  expenseAccountingMonth,
  isAnnouncementVisibleSince,
  MIN_ACCOUNTING_MONTH,
  societyDate,
  societyDateFromTimestamp,
} from "@/lib/accounting-date";
import { PERSONAL_EXPENSE_CATEGORIES, type PersonalExpenseCategory, type PersonalExpenseMode } from "@/lib/personal-expenses";
import { rateForMonth, type MaintenanceBill, type MaintenanceRate } from "@/lib/billing-config";
import { fyRange, fyStartOf } from "@/lib/format";
import { evaluateHouseTaxReminder, normalizePaidCycles, summarizeSocietyHouseTax } from "@/lib/house-tax";
import { maintenanceStatement, type BillingPayment } from "@/lib/maintenance";
import {
  isAffirmative,
  isDirectNavigateIntent,
  localAssistantReply,
  localizedOpeningMessage,
  normalizeVoiceTranscript,
  sectionsForRole,
  type AssistantFacts,
  type AssistantLang,
  type AssistantReply,
  type FlatStatementSummary,
} from "@/lib/assistant-logic";

export type { AssistantLang, AssistantReply };

const langSchema = z.enum(["en-IN", "te-IN", "hi-IN"]).default("en-IN");

const input = z.object({
  question: z.string().trim().min(1).max(1000),
  lang: langSchema.optional(),
  portalMode: z.enum(["owner", "tenant"]).optional(),
  inSocietyContext: z.boolean().optional(),
  societySlug: z.string().trim().max(120).nullable().optional(),
  history: z
    .array(z.object({ from: z.enum(["you", "helper"]), text: z.string().max(600) }))
    .max(8)
    .optional(),
  pendingLink: z.string().nullable().optional(),
  pendingLinkLabel: z.string().nullable().optional(),
});

const ttsInput = z.object({
  text: z.string().trim().min(1).max(700),
  lang: langSchema,
});

export type TtsReply =
  | { ok: true; mimeType: "audio/mpeg" | "audio/wav"; audioBase64: string; provider: "cloud-tts" | "gemini-tts" }
  | { ok: false };

const transcribeInput = z.object({
  audioBase64: z.string().min(8).max(4_500_000),
  mimeType: z.string().trim().min(3).max(100),
  lang: langSchema.default("en-IN"),
});

export type TranscribeReply =
  | { ok: true; text: string; provider: "gateway" | "gemini" }
  | { ok: false; reason?: "no_key" | "empty" | "failed" };

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Wraps raw 24kHz 16-bit mono PCM bytes in a standard RIFF/WAV header for universal browser playback (iOS/Android/Desktop). */
function pcm24kToWavBase64(pcmBase64: string): string {
  const pcm = base64ToBytes(pcmBase64);
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) wav[offset + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return bytesToBase64(wav);
}

// Chirp3-HD-Aoede uses the EXACT same warm female speaker across English, Telugu, and Hindi.
const CLOUD_TTS_VOICES: Record<AssistantLang, string[]> = {
  "en-IN": ["en-IN-Chirp3-HD-Aoede", "en-IN-Neural2-A", "en-IN-Standard-A"],
  "te-IN": ["te-IN-Chirp3-HD-Aoede", "te-IN-Standard-A"],
  "hi-IN": ["hi-IN-Chirp3-HD-Aoede", "hi-IN-Neural2-A", "hi-IN-Standard-A"],
};

async function tryCloudTts(text: string, lang: AssistantLang): Promise<TtsReply | null> {
  const apiKey = process.env["GOOGLE_TTS_API_KEY"];
  let authHeader: string | null = null;
  if (!apiKey) {
    try {
      const token = await getCloudPlatformAccessToken();
      authHeader = `Bearer ${token}`;
    } catch {
      return null;
    }
  }
  const url = apiKey
    ? `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`
    : "https://texttospeech.googleapis.com/v1/text:synthesize";

  for (const voiceName of CLOUD_TTS_VOICES[lang]) {
    try {
      const isChirp = voiceName.includes("Chirp3");
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: lang, name: voiceName, ssmlGender: "FEMALE" },
          audioConfig: isChirp
            ? { audioEncoding: "MP3", speakingRate: 0.98 }
            : { audioEncoding: "MP3", speakingRate: 0.98, pitch: 0.5 },
        }),
        signal: AbortSignal.timeout(3_500),
      });
      if (res.ok) {
        const json = (await res.json()) as { audioContent?: string };
        if (json.audioContent) {
          return { ok: true, mimeType: "audio/mpeg", audioBase64: json.audioContent, provider: "cloud-tts" };
        }
      } else if (res.status === 403 || res.status === 401) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function tryGeminiTts(text: string, lang: AssistantLang): Promise<TtsReply | null> {
  const geminiKey = process.env["GEMINI_API_KEY"];
  if (!geminiKey) return null;
  const langName = lang === "te-IN" ? "Telugu" : lang === "hi-IN" ? "Hindi" : "Indian English";
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `Speak the following ${langName} message in a warm, friendly Indian female voice, clearly and naturally, without adding extra words:\n${text}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Aoede" },
              },
            },
          },
        }),
        signal: AbortSignal.timeout(4_500),
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
      }>;
    };
    const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) return null;
    const mime = (inline.mimeType ?? "").toLowerCase();
    if (mime.includes("mpeg") || mime.includes("mp3")) {
      return { ok: true, mimeType: "audio/mpeg", audioBase64: inline.data, provider: "gemini-tts" };
    }
    if (mime.includes("wav")) {
      return { ok: true, mimeType: "audio/wav", audioBase64: inline.data, provider: "gemini-tts" };
    }
    return { ok: true, mimeType: "audio/wav", audioBase64: pcm24kToWavBase64(inline.data), provider: "gemini-tts" };
  } catch {
    return null;
  }
}

/** Synthesizes Naina's unified Aoede Indian female voice on the server across EN, TE, and HI. */
export const synthesizeNainaSpeech = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => ttsInput.parse(data))
  .handler(async ({ data }): Promise<TtsReply> => {
    const clean = data.text.replace(/[₹]/g, " rupees ").replace(/\s+/g, " ").trim().slice(0, 600);
    if (!clean) return { ok: false };
    const cloud = await tryCloudTts(clean, data.lang);
    if (cloud) return cloud;
    const gemini = await tryGeminiTts(clean, data.lang);
    if (gemini) return gemini;
    return { ok: false };
  });

export const getVoiceConfig = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async (): Promise<{ serverAudioTranscription: boolean }> => {
    return {
      serverAudioTranscription: Boolean(process.env["LOVABLE_API_KEY"] || process.env["GEMINI_API_KEY"]),
    };
  });

/**
 * Transcribes recorded voice audio (including mixed Tenglish / Hinglish / Indian English and iOS Safari audio)
 * using the configured transcription gateway model or Gemini multimodal audio fallback.
 */
export const transcribeNainaSpeech = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => transcribeInput.parse(data))
  .handler(async ({ data }): Promise<TranscribeReply> => {
    const base64Clean = data.audioBase64.includes(",") ? (data.audioBase64.split(",").pop() ?? "") : data.audioBase64;
    if (!base64Clean) return { ok: false, reason: "empty" };
    const cleanMime = data.mimeType.split(";")[0]?.trim() || "audio/webm";
    const isoLang = data.lang === "te-IN" ? "te" : data.lang === "hi-IN" ? "hi" : "en";

    if (process.env["LOVABLE_API_KEY"]) {
      try {
        const { transcribeAudio } = await import("@lovable.dev/ai-gateway");
        const bytes = base64ToBytes(base64Clean);
        const audioBlob = new Blob([Uint8Array.from(bytes)], { type: cleanMime });
        const res = await transcribeAudio({
          model: "google/gemini-3.5-transcribe",
          file: audioBlob,
          language: isoLang,
          response_format: "json",
        });
        const text = typeof (res as { text?: unknown }).text === "string" ? (res as { text: string }).text.trim() : "";
        if (text) return { ok: true, text, provider: "gateway" };
      } catch (e) {
        console.error("Gateway audio transcription error:", e);
      }
    }

    const geminiKey = process.env["GEMINI_API_KEY"];
    if (geminiKey) {
      const langLabel = data.lang === "te-IN" ? "Telugu or Tenglish" : data.lang === "hi-IN" ? "Hindi or Hinglish" : "Indian English";
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Transcribe the spoken ${langLabel} user query for an apartment society app (SadanCloud) accurately and concisely with no commentary or quotes. Handle Indian accents, mixed English + Hindi/Hinglish or Telugu/Tenglish naturally, and preserve exact numbers, flat numbers (like 101, 205), ₹ amounts, and terms like house tax (హౌస్ ట్యాక్స్ / हाउस टैक्स), PTIN, maintenance (మెయింటెనెన్స్ / मेंटेनेंस), corpus fund (కార్పస్ ఫండ్ / कॉर्पस फंड), UPI (యూపీఐ / यूपीआई), complaint (ఫిర్యాదు / शिकायत), approval (అప్రూవల్ / अप्रूवल), treasurer, secretary, president, receipt, daily expense (రోజువారీ ఖర్చు / दैनिक खर्च), groceries, milk, vegetables, and maid.`,
                    },
                    { inlineData: { mimeType: cleanMime, data: base64Clean } },
                  ],
                },
              ],
            }),
            signal: AbortSignal.timeout(12_000),
          },
        );
        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = (json.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
          if (text) return { ok: true, text, provider: "gemini" };
        }
      } catch (e) {
        console.error("Gemini audio transcription error:", e);
      }
      return { ok: false, reason: "failed" };
    }

    return { ok: false, reason: "no_key" };
  });

// Read-only helper: every lookup runs as the signed-in user with society_id filtering, so database rules enforce isolation.
export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data, context }): Promise<AssistantReply> => {
    const lang: AssistantLang = data.lang ?? "en-IN";
    const portalMode = data.portalMode ?? "owner";
    const token = context.firebaseToken;
    const [roleDoc, profileDoc] = await Promise.all([
      fsGetDoc(token, `user_roles/${context.userId}`).catch(() => null),
      fsGetDoc(token, `profiles/${context.userId}`).catch(() => null),
    ]);
    const role = extractRole(roleDoc);
    const committee = ["admin", "president", "secretary"].includes(role);
    const anyCommittee = role !== "resident";
    let societyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"].trim() : null;
    const requestedSlug = typeof data.societySlug === "string" ? data.societySlug.trim().replace(/^\/+|\/+$/g, "") : "";
    let slugSocietyDoc: Record<string, unknown> | null = null;
    if (role === "admin" && requestedSlug) {
      const slugMatches = await fsQueryEqual(token, "societies", "slug", requestedSlug, 1).catch(() => []);
      if (slugMatches[0] && typeof slugMatches[0]["id"] === "string") {
        slugSocietyDoc = slugMatches[0];
        societyId = slugMatches[0]["id"];
      }
    }
    const inSocietyContext = role === "admin" ? Boolean((data.inSocietyContext || slugSocietyDoc) && societyId) : true;

    const today = societyDate();
    const currentMonth = today.slice(0, 7);

    const mergeById = (
      rootDocs: Array<Record<string, unknown>>,
      subDocs: Array<Record<string, unknown>>,
    ): Array<Record<string, unknown>> => {
      const byId = new Map<string, Record<string, unknown>>();
      for (const d of rootDocs) {
        if (belongsToSociety(d["society_id"], societyId)) {
          byId.set(String(d["id"] ?? ""), d);
        }
      }
      for (const d of subDocs) {
        const sid = d["society_id"];
        if (sid === undefined || sid === null || sid === "" || belongsToSociety(sid, societyId)) {
          byId.set(String(d["id"] ?? ""), d);
        }
      }
      return Array.from(byId.values());
    };

    // Mirrors client `loadSocietyDocs`: reads both societies/{id}/{col} and root {col} so neither legacy s1 nor new docs drop.
    const loadMerged = async (col: string): Promise<Array<Record<string, unknown>>> => {
      if (!societyId) return [];
      const [subDocs, rootDocs] = await Promise.all([
        fsListCollection(token, `societies/${societyId}/${col}`).catch(() => []),
        role === "admin" && societyId === "s1"
          ? fsListCollection(token, col).catch(() => [])
          : fsQueryEqual(token, col, "society_id", societyId).catch(() => []),
      ]);
      return mergeById(rootDocs, subDocs);
    };

    const loadBoardDoc = async (): Promise<Record<string, unknown> | null> => {
      if (!societyId) return null;
      const rootBoard = await fsGetDoc(token, `society_board/${societyId}`).catch(() => null);
      if (rootBoard) return rootBoard;
      const subBoard = await fsGetDoc(token, `societies/${societyId}/board/current`).catch(() => null);
      if (subBoard) return subBoard;
      return fsGetDoc(token, `societies/${societyId}/committee_board/current`).catch(() => null);
    };

    const loadSettingsDoc = async (): Promise<Record<string, unknown> | null> => {
      if (!societyId) return null;
      const sub = await fsGetDoc(token, `societies/${societyId}/settings/current`).catch(() => null);
      if (sub) return sub;
      return societyId === "s1" ? fsGetDoc(token, "society_settings/current").catch(() => null) : null;
    };

    const [
      allFlats,
      allPayments,
      rawBills,
      allComplaints,
      allAnnouncements,
      allProposals,
      allRegistrations,
      societyDoc,
      settingsDoc,
      rawRates,
      directory,
      files,
      reports,
      polls,
      equipmentList,
      committeeBoardDoc,
      allExpenses,
      allRecurring,
      rawSocieties,
      rawSupportTickets,
      rawPersonalExpenses,
      personalBudgetDoc,
    ] = await Promise.all([
      loadMerged("flats"),
      loadMerged("payments"),
      loadMerged("maintenance_bills"),
      loadMerged("complaints"),
      loadMerged("announcements"),
      committee ? loadMerged("change_proposals") : Promise.resolve([]),
      committee ? loadMerged("flat_registrations") : Promise.resolve([]),
      slugSocietyDoc
        ? Promise.resolve(slugSocietyDoc)
        : societyId
          ? fsGetDoc(token, `societies/${societyId}`).catch(() => null)
          : Promise.resolve(null),
      loadSettingsDoc(),
      loadMerged("maintenance_rates"),
      loadMerged("society_directory"),
      loadMerged("society_files"),
      anyCommittee ? loadMerged("financial_reports") : Promise.resolve([]),
      loadMerged("society_polls"),
      loadMerged("society_equipment"),
      loadBoardDoc(),
      anyCommittee ? loadMerged("expenses") : Promise.resolve([]),
      anyCommittee ? loadMerged("recurring_expenses") : Promise.resolve([]),
      role === "admin" ? fsListCollection(token, "societies").catch(() => []) : Promise.resolve([]),
      role === "admin" ? fsListCollection(token, "support_tickets").catch(() => []) : Promise.resolve([]),
      fsQueryEqual(token, "personal_expenses", "user_id", context.userId).catch(() => []),
      fsGetDoc(token, `personal_expense_budgets/${context.userId}_${currentMonth}`).catch(() => null),
    ]);

    const allBills: MaintenanceBill[] = rawBills
      .map((b) => ({
        flat_id: String(b["flat_id"] ?? ""),
        bill_month: String(b["bill_month"] ?? ""),
        amount: Number(b["amount"] ?? 0),
        due_date: String(b["due_date"] ?? ""),
      }));

    const isDedicatedTenant =
      role === "resident" &&
      !allFlats.some((f) => f["resident_user_id"] === context.userId) &&
      allFlats.some((f) => f["tenant_user_id"] === context.userId);
    const effectivePortalMode: "owner" | "tenant" = isDedicatedTenant ? "tenant" : portalMode;
    const isTenantView = role === "resident" && effectivePortalMode === "tenant";

    const rates: MaintenanceRate[] = rawRates
      .map((r) => ({
        effective_month: String(r["effective_month"] ?? ""),
        monthly_amount: Number(r["monthly_amount"] ?? 0),
        due_day: Number(r["due_day"] ?? 1),
        fy_start_month: Number(r["fy_start_month"] ?? 4),
      }))
      .filter((r) => r.effective_month.length >= 7 && r.monthly_amount > 0)
      .sort((a, b) => a.effective_month.localeCompare(b.effective_month));
    if (rates.length === 0 && settingsDoc && Number(settingsDoc["monthly_amount"] ?? 0) > 0) {
      rates.push({
        effective_month: "1900-01-01",
        monthly_amount: Number(settingsDoc["monthly_amount"]),
        due_day: Number(settingsDoc["due_day"] ?? 10),
        fy_start_month: Number(settingsDoc["fy_start_month"] ?? 4),
      });
    }
    const activeRate = rateForMonth(rates, currentMonth);
    const fyStartMonth = Number(settingsDoc?.["fy_start_month"] ?? activeRate.fy_start_month ?? 4);
    const fy = fyStartOf(new Date(`${today}T00:00:00Z`), fyStartMonth);
    const fundYearDoc =
      anyCommittee && societyId
        ? (await fsGetDoc(token, `societies/${societyId}/fund_years/${fy}`).catch(() => null)) ??
          (societyId === "s1" ? await fsGetDoc(token, `fund_years/${fy}`).catch(() => null) : null)
        : null;

    const billingPayments: BillingPayment[] = allPayments.map((p) => ({
      flat_id: String(p["flat_id"] ?? ""),
      amount: Number(p["amount"] ?? 0),
      paid_on: String(p["paid_on"] ?? ""),
      status: String(p["status"] ?? "pending"),
    }));

    const buildFlatSummary = (f: Record<string, unknown>, includeOwnerPrivate: boolean): FlatStatementSummary => {
      const id = String(f["id"] ?? "");
      const flatBase = {
        id,
        billing_start: typeof f["billing_start"] === "string" && f["billing_start"] ? f["billing_start"] : "2025-01",
      };
      const st = maintenanceStatement(flatBase, billingPayments, currentMonth, rates, allBills);
      const ht = includeOwnerPrivate
        ? evaluateHouseTaxReminder(
            {
              id,
              flat_number: String(f["flat_number"] ?? ""),
              house_tax_number: typeof f["house_tax_number"] === "string" ? f["house_tax_number"] : null,
              house_tax_cycle: typeof f["house_tax_cycle"] === "string" ? f["house_tax_cycle"] : null,
              house_tax_amount: typeof f["house_tax_amount"] === "number" ? f["house_tax_amount"] : null,
              house_tax_due_date: typeof f["house_tax_due_date"] === "string" ? f["house_tax_due_date"] : null,
              house_tax_remind_days: typeof f["house_tax_remind_days"] === "number" ? f["house_tax_remind_days"] : null,
              house_tax_paid_cycles: normalizePaidCycles(f["house_tax_paid_cycles"]),
            },
            today,
          )
        : null;

      return {
        id,
        flat_number: String(f["flat_number"] ?? ""),
        ...(role !== "treasurer" && !isTenantView && typeof f["resident_name"] === "string"
          ? { resident_name: f["resident_name"] }
          : {}),
        ...(typeof f["occupancy"] === "string" ? { occupancy: f["occupancy"] } : {}),
        ...(role !== "treasurer" && typeof f["tenant_name"] === "string" ? { tenant_name: f["tenant_name"] } : {}),
        ...(typeof f["floor"] === "string" ? { floor: f["floor"] } : {}),
        ...(typeof f["parking_slot"] === "string" ? { parking_slot: f["parking_slot"] } : {}),
        ...(typeof f["vehicle_type"] === "string" ? { vehicle_type: f["vehicle_type"] } : {}),
        ...(typeof f["vehicle_numbers"] === "string" ? { vehicle_numbers: f["vehicle_numbers"] } : {}),
        monthly_bill: st.billed,
        outstanding: st.outstanding,
        previous_outstanding: st.previous,
        current_outstanding: st.currentOutstanding,
        advance_credit: st.credit,
        due_date: st.dueDate,
        status: st.status,
        ...(ht
          ? {
              house_tax_number: ht.taxNumber,
              house_tax_amount: ht.amount,
              house_tax_due_date: ht.dueDate,
              house_tax_state: ht.state,
            }
          : {}),
      };
    };

    const myFlatDocs = allFlats
      .filter((f) =>
        isDedicatedTenant
          ? f["tenant_user_id"] === context.userId
          : f["resident_user_id"] === context.userId,
      )
      .sort((a, b) => String(a["flat_number"] ?? "").localeCompare(String(b["flat_number"] ?? "")));
    const myFlats: FlatStatementSummary[] = myFlatDocs.map((f) => buildFlatSummary(f, !isTenantView));

    const sections = sectionsForRole({
      role,
      portalMode: effectivePortalMode,
      hasOwnFlat: myFlats.length > 0,
      inSocietyContext,
    });

    // Instant voice/chat confirmation for a previously offered page redirect.
    if (data.pendingLink && isAffirmative(data.question)) {
      const sec = sections.find((x) => x.path === data.pendingLink);
      if (sec) {
        return {
          answer: localizedOpeningMessage(lang, sec.label),
          link: sec.path,
          linkLabel: sec.label,
          autoNavigate: true,
          complaint: null,
        };
      }
    }

    const societyName = (typeof societyDoc?.["name"] === "string" ? societyDoc["name"].trim() : "") || "your apartment society";
    const myFlatIdSet = new Set(myFlats.map((f) => f.id));
    const myPayments = allPayments
      .filter((p) => myFlatIdSet.has(String(p["flat_id"] ?? "")))
      .sort((a, b) => String(b["paid_on"] ?? "").localeCompare(String(a["paid_on"] ?? "")));
    const myConfirmedTotal = myPayments
      .filter((p) => p["status"] === "confirmed")
      .reduce((sum, p) => sum + Number(p["amount"] ?? 0), 0);
    const myPendingCount = myPayments.filter((p) => p["status"] === "pending").length;
    const pendingPaymentsCount = allPayments.filter((p) => p["status"] === "pending").length;
    const rawName =
      (typeof profileDoc?.["full_name"] === "string" && profileDoc["full_name"].trim()) ||
      (isDedicatedTenant
        ? (myFlatDocs[0]?.["tenant_name"] as string | undefined)
        : (allFlats.find((f) => f["resident_user_id"] === context.userId)?.["resident_name"] as string | undefined)) ||
      "there";
    const firstName = rawName.trim().split(/\s+/)[0] || "there";

    const sortedAllFlats = [...allFlats].sort((a, b) =>
      String(a["flat_number"] ?? "").localeCompare(String(b["flat_number"] ?? "")),
    );
    const allFlatSummaries = anyCommittee ? sortedAllFlats.map((f) => buildFlatSummary(f, committee)) : myFlats;
    const openSupportTicketsCount = rawSupportTickets.filter((t) => t["status"] === "open").length;

    let societyFinanceSummary: AssistantFacts["society_finance_summary"];
    let recentExpenses: AssistantFacts["recent_expenses"];
    if (anyCommittee) {
      const paidFlats = allFlatSummaries.filter((f) => (f.outstanding ?? 0) === 0);
      const unpaidFlats = allFlatSummaries.filter((f) => (f.outstanding ?? 0) > 0);
      const totalOutstanding = unpaidFlats.reduce((s, f) => s + Number(f.outstanding ?? 0), 0);
      const monthCollected = allPayments
        .filter((p) => p["status"] === "confirmed" && String(p["paid_on"] ?? "").slice(0, 7) === currentMonth)
        .reduce((s, p) => s + Number(p["amount"] ?? 0), 0);

      const { from, to } = fyRange(fy, fyStartMonth);
      const fyReceipts = allPayments
        .filter((p) => {
          if (p["status"] !== "confirmed") return false;
          const paidOn = String(p["paid_on"] ?? "");
          return paidOn >= from && paidOn < to && paidOn <= today;
        })
        .reduce((s, p) => s + Number(p["amount"] ?? 0), 0);
      const mappedExps = allExpenses.map((e) => ({
        date: String(e["expense_date"] ?? ""),
        month: expenseAccountingMonth({
          expense_month: typeof e["expense_month"] === "string" ? e["expense_month"] : null,
          expense_date: String(e["expense_date"] ?? ""),
        }),
        category: String(e["category"] ?? "Other"),
        description: String(e["description"] ?? ""),
        amount: Number(e["amount"] ?? 0),
      }));
      const fySpent = mappedExps
        .filter((e) => e.month >= from.slice(0, 7) && e.month < to.slice(0, 7) && e.month <= today.slice(0, 7))
        .reduce((s, e) => s + e.amount, 0);
      const monthExpensesTotal = mappedExps
        .filter((e) => e.month === currentMonth)
        .reduce((s, e) => s + e.amount, 0);
      const corpusOpening = fundYearDoc ? Number(fundYearDoc["opening_balance"] ?? 0) : 0;

      const houseTaxSummary = committee
        ? summarizeSocietyHouseTax(
            sortedAllFlats.map((f) => ({
              id: String(f["id"] ?? ""),
              flat_number: String(f["flat_number"] ?? ""),
              resident_name: typeof f["resident_name"] === "string" ? f["resident_name"] : null,
              house_tax_number: typeof f["house_tax_number"] === "string" ? f["house_tax_number"] : null,
              house_tax_cycle: typeof f["house_tax_cycle"] === "string" ? f["house_tax_cycle"] : null,
              house_tax_amount: typeof f["house_tax_amount"] === "number" ? f["house_tax_amount"] : null,
              house_tax_due_date: typeof f["house_tax_due_date"] === "string" ? f["house_tax_due_date"] : null,
              house_tax_remind_days: typeof f["house_tax_remind_days"] === "number" ? f["house_tax_remind_days"] : null,
              house_tax_paid_cycles: normalizePaidCycles(f["house_tax_paid_cycles"]),
            })),
            today,
          )
        : null;

      societyFinanceSummary = {
        paid_flats_count: paidFlats.length,
        unpaid_flats_count: unpaidFlats.length,
        unpaid_flat_numbers: unpaidFlats.map((f) => f.flat_number),
        total_outstanding: totalOutstanding,
        total_collected_month: monthCollected,
        month_expenses_total: monthExpensesTotal,
        corpus_opening: corpusOpening,
        corpus_fund_balance: corpusOpening + fyReceipts - fySpent,
        recurring_active_count: allRecurring.filter((r) => r["status"] === "active").length,
        ...(houseTaxSummary
          ? {
              house_tax_paid_count: houseTaxSummary.counts.paid,
              house_tax_unpaid_flats: houseTaxSummary.rows
                .filter((r) => r.status.state !== "paid")
                .map((r) => r.flatNumber),
            }
          : {}),
        ...(committee
          ? {
              pending_registrations_count: allRegistrations.filter((r) => r["status"] === "pending").length,
            }
          : {}),
      };
      recentExpenses = mappedExps
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 10)
        .map(({ date, category, description, amount }) => ({ date, category, description, amount }));
    }

    let personalSummary: AssistantFacts["personal_expenses_summary"];
    if (!isTenantView) {
      const monthPersonal = rawPersonalExpenses.filter((pe) => {
        const sid = typeof pe["society_id"] === "string" ? pe["society_id"] : "";
        if (societyId && sid && sid !== societyId) return false;
        const m = String(pe["expense_month"] ?? String(pe["expense_date"] ?? "").slice(0, 7));
        return m === currentMonth;
      });
      const monthTotal = monthPersonal.reduce((s, pe) => s + Number(pe["amount"] ?? 0), 0);
      const rawBudget = personalBudgetDoc ? Number(personalBudgetDoc["amount"] ?? 0) : 0;
      const budget = Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : null;
      if (monthPersonal.length > 0 || budget !== null) {
        personalSummary = {
          month: currentMonth,
          month_total: monthTotal,
          budget,
          budget_remaining: budget !== null ? budget - monthTotal : null,
        };
      }
    }

    const committeeMembersRaw = Array.isArray(committeeBoardDoc?.["members"])
      ? (committeeBoardDoc["members"] as Array<Record<string, unknown>>)
      : [];

    const facts: AssistantFacts = {
      society_name: societyName,
      user_name: firstName,
      role,
      portal_mode: effectivePortalMode,
      current_month: currentMonth,
      app_sections: sections,
      maintenance_rate: {
        monthly_amount: activeRate.monthly_amount,
        due_day: activeRate.due_day,
        upi_id: typeof settingsDoc?.["upi_id"] === "string" ? settingsDoc["upi_id"] : null,
        payee_name: typeof settingsDoc?.["payee_name"] === "string" ? settingsDoc["payee_name"] : null,
      },
      ...(role === "admin"
        ? {
            societies_count: rawSocieties.length,
            open_support_tickets_count: openSupportTicketsCount,
          }
        : {}),
      ...(societyFinanceSummary ? { society_finance_summary: societyFinanceSummary } : {}),
      ...(recentExpenses ? { recent_expenses: recentExpenses } : {}),
      ...(!isTenantView && polls.length
        ? {
            polls: polls.slice(0, 10).map((p) => ({
              title: String(p["title"] ?? "Poll"),
              status: String(p["status"] ?? "active"),
              expires_at: typeof p["expires_at"] === "string" ? p["expires_at"] : null,
            })),
          }
        : {}),
      ...(!isTenantView && equipmentList.length
        ? {
            equipment: equipmentList.slice(0, 20).map((e) => ({
              name: String(e["name"] ?? ""),
              category: typeof e["category"] === "string" ? e["category"] : "",
              next_service: typeof e["next_service"] === "string" ? e["next_service"] : null,
            })),
          }
        : {}),
      ...(!isTenantView && committeeMembersRaw.length
        ? {
            committee_board: {
              members: committeeMembersRaw.map((m) => ({
                name: String(m["name"] ?? ""),
                designation: String(m["designation"] ?? ""),
              })),
              office_address: typeof committeeBoardDoc?.["office_address"] === "string" ? committeeBoardDoc["office_address"] : "",
              term: typeof committeeBoardDoc?.["term"] === "string" ? committeeBoardDoc["term"] : "",
            },
          }
        : {}),
      ...(personalSummary ? { personal_expenses_summary: personalSummary } : {}),
      documents_on_documents_page: isTenantView ? [] : files.slice(0, 60),
      financial_reports_on_reports_page: isTenantView ? [] : reports.slice(0, 20),
      own_flats: myFlats,
      flat_accounts: allFlatSummaries.slice(0, 80) as Array<Record<string, unknown>>,
      my_payments_summary: {
        confirmed_total: myConfirmedTotal,
        pending_count: myPendingCount,
        last_paid_on: myPayments[0] ? String(myPayments[0]["paid_on"] ?? "") : null,
      },
      pending_payments_count: anyCommittee ? pendingPaymentsCount : myPendingCount,
      complaints: isTenantView
        ? []
        : (committee ? allComplaints : allComplaints.filter((c) => c["owner_id"] === context.userId)).slice(0, 30),
      announcements: allAnnouncements
        .filter((a) => {
          if (a["published"] !== true) return false;
          if (isTenantView && a["audience"] === "committee") return false;
          if (!anyCommittee) {
            const sinceDate =
              societyDateFromTimestamp(typeof roleDoc?.["first_login_date"] === "string" ? roleDoc["first_login_date"] : null) ??
              societyDateFromTimestamp(typeof roleDoc?.["created_at"] === "string" ? roleDoc["created_at"] : null);
            if (!isAnnouncementVisibleSince({ created_at: a["created_at"], event_date: a["event_date"] }, sinceDate)) {
              return false;
            }
          }
          return true;
        })
        .slice(0, 10),
      pending_approvals: committee ? allProposals.filter((p) => p["status"] === "pending").slice(0, 30) : [],
      emergency_directory: isTenantView ? [] : directory.slice(0, 100),
    };

    const langDirective =
      lang === "te-IN"
        ? "ALWAYS reply in natural, warm, conversational Telugu (తెలుగు script) using polite feminine first-person grammar (e.g., 'చెబుతున్నాను', 'ఓపెన్ చేస్తున్నాను'). Even if the user writes in English or Tenglish, reply in Telugu."
        : lang === "hi-IN"
          ? "ALWAYS reply in natural, warm, conversational Hindi (हिन्दी Devanagari script) using polite feminine first-person grammar (e.g., 'बता रही हूँ', 'खोल रही हूँ', 'कर सकती हूँ' — NEVER masculine forms like 'बता रहा हूँ'). Even if the user writes in English or Hinglish, reply in Hindi."
          : "ALWAYS reply in warm, friendly, conversational Indian English.";

    const systemPrompt = `You are Naina, the warm, friendly female AI assistant for ${role === "admin" ? "SadanCloud Admin" : societyName} on SadanCloud.
${langDirective}
Keep replies to 1-3 clear, spoken-friendly sentences (no markdown bullets or asterisks since your reply is spoken aloud). NEVER repeat your introductory greeting unless the user simply said hello/hi.
Use ONLY the FACTS JSON and SadanCloud feature knowledge below; never invent numbers or leak other flats' private details to residents/tenants. Amounts are in Indian Rupees (₹).
SadanCloud App Knowledge:
- Maintenance billing runs on effective monthly rates; confirmed UPI/cash receipts settle oldest dues first and generate PDF receipts.
- Maker-Checker Governance: Secretary changes create proposals in Approvals; Treasurer confirms payments and Corpus Fund; President gives final approval on expenses, settings, roles, and financial report snapshots.
- Multi-flat & Tenant modes: Owners with 2+ flats share one login linking all owned flats. Rented flats support either 4-digit Owner PIN Tenant Mode or Isolated Per-Flat Tenant Logins (set in Flats & Residents -> Manage login) restricted strictly to that rented flat.
- Owner tools (hidden in Tenant Mode): House Tax PTIN reminders (President/Secretary can track Paid vs Unpaid flats on Dashboard), Private My Daily Expenses tracker with monthly budget & interactive Pie Chart, Polls, Complaints, Emergency Directory, Documents, and WhatsApp Flat Onboarding (/onboard/<slug>).
Return valid JSON matching: {"answer": string, "link": string | null, "autoNavigate": boolean, "complaint": null | {"flatId": string, "title": string, "description": string, "category": string}, "expense": null | {"amount": number, "category": string, "expenseDate": string, "method": "upi" | "cash" | "card", "note": string, "isRecurring": boolean}}.
Today's date is ${today}.
Navigation & action rules:
- The user's role is "${role}" (portal_mode: "${effectivePortalMode}"). ONLY choose "link" from app_sections in FACTS.
- If the user explicitly asks to open / go to / navigate to a page, set "autoNavigate": true and warmly confirm you are opening it now.
- Otherwise, FIRST give the concrete facts answering their question, set "autoNavigate": false, and warmly ask if they would like you to open that page.
- If the user wants to report a new problem and has own_flats and /complaints is in app_sections, fill "complaint" with flatId from own_flats, a short title, description, and category from: ${complaintCategories.join(", ")}. Otherwise complaint is null.
- If the user asks to log/add/record a personal household expense (e.g. "Add ₹350 for groceries", "Paid 1500 to maid") AND /daily-expenses is in app_sections (not Tenant mode), fill "expense" with amount (>0), category from [${PERSONAL_EXPENSE_CATEGORIES.join(", ")}], expenseDate (YYYY-MM-DD, default ${today}), method ("upi" | "cash" | "card"), concise note, and isRecurring boolean, and set "link": "/daily-expenses", "autoNavigate": false. Otherwise expense is null.
FACTS: ${JSON.stringify(facts)}`;

    const parseJsonReply = (raw: string): AssistantReply => {
      const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
      const parsed = JSON.parse(cleaned) as AssistantReply;
      if (!parsed || typeof parsed.answer !== "string" || !parsed.answer.trim()) {
        throw new Error("Assistant reply missing answer text");
      }
      return parsed;
    };

    const finalize = (parsed: AssistantReply): AssistantReply => {
      if (parsed.complaint && (!myFlats.some((f) => f.id === parsed.complaint?.flatId) || !sections.some((s) => s.path === "/complaints"))) {
        parsed.complaint = null;
      }
      if (parsed.expense) {
        const canPersonalExpense = !isTenantView && sections.some((s) => s.path === "/daily-expenses");
        const amt = Number(parsed.expense.amount);
        if (!canPersonalExpense || !Number.isFinite(amt) || amt <= 0 || amt > 1_000_000) {
          parsed.expense = null;
        } else {
          const validCat = (PERSONAL_EXPENSE_CATEGORIES as readonly string[]).includes(parsed.expense.category)
            ? (parsed.expense.category as PersonalExpenseCategory)
            : ("Other" as PersonalExpenseCategory);
          const rawDate = typeof parsed.expense.expenseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.expense.expenseDate)
            ? parsed.expense.expenseDate
            : today;
          const clampedMonth = clampAccountingMonth(rawDate.slice(0, 7));
          const safeDate =
            rawDate.slice(0, 7) < MIN_ACCOUNTING_MONTH || rawDate > today
              ? `${clampedMonth}${rawDate.slice(7)}` > today
                ? today
                : `${clampedMonth}-01`
              : rawDate;
          const method: PersonalExpenseMode =
            parsed.expense.method === "cash" || parsed.expense.method === "card" ? parsed.expense.method : "upi";
          parsed.expense = {
            amount: amt,
            category: validCat,
            expenseDate: safeDate,
            method,
            note: String(parsed.expense.note || validCat).trim().slice(0, 80) || validCat,
            isRecurring: Boolean(parsed.expense.isRecurring),
          };
        }
      } else {
        parsed.expense = null;
      }
      const sec = sections.find((x) => x.path === parsed.link);
      parsed.link = sec ? sec.path : null;
      parsed.linkLabel = sec ? sec.label : null;
      parsed.autoNavigate = Boolean(sec && (parsed.autoNavigate || isDirectNavigateIntent(normalizeVoiceTranscript(data.question))));
      return parsed;
    };

    const historyContents = (data.history ?? []).slice(-6).map((m) => ({
      role: m.from === "you" ? "user" : "model",
      parts: [{ text: m.text }],
    }));

    const geminiKey = process.env["GEMINI_API_KEY"];
    if (geminiKey) {
      try {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [...historyContents, { role: "user", parts: [{ text: data.question }] }],
              generationConfig: { responseMimeType: "application/json" },
            }),
            signal: AbortSignal.timeout(12_000),
          },
        );
        if (gRes.ok) {
          const gJson = (await gRes.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          const text = gJson.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          if (text) return finalize(parseJsonReply(text));
        }
      } catch (e) {
        console.error("Gemini assistant error:", e);
      }
    }

    if (process.env["LOVABLE_API_KEY"]) {
      const { generateResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
      const historyBlock = (data.history ?? []).length
        ? `\nRECENT CONVERSATION:\n${(data.history ?? [])
            .slice(-6)
            .map((m) => `${m.from === "you" ? "User" : "Naina"}: ${m.text}`)
            .join("\n")}`
        : "";
      try {
        const res = await generateResponse({
          model: "openai/gpt-6-astra",
          instructions: `${systemPrompt}${historyBlock}`,
          input: data.question,
          text: {
            format: {
              type: "json_schema",
              name: "reply",
              strict: true,
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["answer", "link", "autoNavigate", "complaint", "expense"],
                properties: {
                  answer: { type: "string" },
                  link: { type: ["string", "null"] },
                  autoNavigate: { type: "boolean" },
                  complaint: {
                    anyOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: ["flatId", "title", "description", "category"],
                        properties: {
                          flatId: { type: "string" },
                          title: { type: "string" },
                          description: { type: "string" },
                          category: { type: "string", enum: [...complaintCategories] },
                        },
                      },
                    ],
                  },
                  expense: {
                    anyOf: [
                      { type: "null" },
                      {
                        type: "object",
                        additionalProperties: false,
                        required: ["amount", "category", "expenseDate", "method", "note", "isRecurring"],
                        properties: {
                          amount: { type: "number" },
                          category: { type: "string", enum: [...PERSONAL_EXPENSE_CATEGORIES] },
                          expenseDate: { type: "string" },
                          method: { type: "string", enum: ["upi", "cash", "card"] },
                          note: { type: "string" },
                          isRecurring: { type: "boolean" },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        });
        let text = "";
        for (const o of res.output ?? []) if (o.type === "message") for (const c of o.content) if (c.type === "output_text") text += c.text;
        return finalize(parseJsonReply(text));
      } catch (error) {
        if (error instanceof GatewayError && error.httpStatus === 402) {
          return { answer: "I'm taking a short break because this month's AI allowance is used up. Please try again later.", link: null, autoNavigate: false, complaint: null };
        }
        console.error(error);
      }
    }

    return localAssistantReply(data.question, lang, facts, sections, myFlats, today);
  });
