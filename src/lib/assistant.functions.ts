import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { fsGetDoc, fsListCollection, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { getCloudPlatformAccessToken } from "@/integrations/firebase/admin-rest.server";
import { complaintCategories } from "@/lib/complaint-rules";
import {
  isAffirmative,
  isDirectNavigateIntent,
  localAssistantReply,
  localizedOpeningMessage,
  sectionsForRole,
  type AssistantFacts,
  type AssistantLang,
  type AssistantReply,
} from "@/lib/assistant-logic";

export type { AssistantLang, AssistantReply };

const langSchema = z.enum(["en-IN", "te-IN", "hi-IN"]).default("en-IN");

const input = z.object({
  question: z.string().trim().min(1).max(1000),
  lang: langSchema.optional(),
  portalMode: z.enum(["owner", "tenant"]).optional(),
  inSocietyContext: z.boolean().optional(),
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
        signal: AbortSignal.timeout(7_000),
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
        signal: AbortSignal.timeout(12_000),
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
    const societyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"].trim() : null;
    const inSocietyContext = role === "admin" ? Boolean(data.inSocietyContext && societyId) : true;

    const scoped = (col: string) =>
      societyId ? fsQueryEqual(token, col, "society_id", societyId).catch(() => []) : Promise.resolve([]);

    const [
      rawFlats,
      rawPayments,
      rawComplaints,
      rawAnnouncements,
      rawProposals,
      societyDoc,
      rawDirectory,
      rawFiles,
      rawReports,
      rawSocieties,
      rawSupportTickets,
    ] = await Promise.all([
      scoped("flats"),
      scoped("payments"),
      scoped("complaints"),
      scoped("announcements"),
      committee ? scoped("change_proposals") : Promise.resolve([]),
      societyId ? fsGetDoc(token, `societies/${societyId}`).catch(() => null) : Promise.resolve(null),
      scoped("society_directory"),
      scoped("society_files"),
      anyCommittee ? scoped("financial_reports") : Promise.resolve([]),
      role === "admin" ? fsListCollection(token, "societies").catch(() => []) : Promise.resolve([]),
      role === "admin" ? fsListCollection(token, "support_tickets").catch(() => []) : Promise.resolve([]),
    ]);

    const allFlats = rawFlats.filter((f) => belongsToSociety(f["society_id"], societyId));
    const allPayments = rawPayments.filter((p) => belongsToSociety(p["society_id"], societyId));
    const allComplaints = rawComplaints.filter((c) => belongsToSociety(c["society_id"], societyId));
    const allAnnouncements = rawAnnouncements.filter((a) => belongsToSociety(a["society_id"], societyId));
    const allProposals = rawProposals.filter((p) => belongsToSociety(p["society_id"], societyId));
    const directory = rawDirectory.filter((d) => belongsToSociety(d["society_id"], societyId));
    const files = rawFiles.filter((f) => belongsToSociety(f["society_id"], societyId));
    const reports = rawReports.filter((r) => belongsToSociety(r["society_id"], societyId));

    const isDedicatedTenant =
      role === "resident" &&
      !allFlats.some((f) => f["resident_user_id"] === context.userId) &&
      allFlats.some((f) => f["tenant_user_id"] === context.userId);
    const effectivePortalMode = isDedicatedTenant ? "tenant" : portalMode;

    const myFlats = allFlats
      .filter((f) =>
        isDedicatedTenant
          ? f["tenant_user_id"] === context.userId
          : f["resident_user_id"] === context.userId,
      )
      .map((f) => ({ id: String(f["id"]), flat_number: String(f["flat_number"] ?? "") }));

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
      (allFlats.find((f) => f["resident_user_id"] === context.userId)?.["resident_name"] as string | undefined) ||
      "there";
    const firstName = rawName.trim().split(/\s+/)[0] || "there";

    const financeFlats = allFlats.map((f) => ({ id: String(f["id"]), flat_number: String(f["flat_number"] ?? ""), society_id: f["society_id"] }));
    const openSupportTicketsCount = rawSupportTickets.filter((t) => t["status"] === "open").length;

    const facts: AssistantFacts = {
      society_name: societyName,
      user_name: firstName,
      role,
      portal_mode: portalMode,
      app_sections: sections,
      ...(role === "admin"
        ? {
            societies_count: rawSocieties.length,
            open_support_tickets_count: openSupportTicketsCount,
          }
        : {}),
      documents_on_documents_page: files.slice(0, 60),
      financial_reports_on_reports_page: reports.slice(0, 20),
      own_flats: myFlats,
      flat_accounts: committee ? allFlats.slice(0, 80) : role === "treasurer" ? financeFlats.slice(0, 80) : myFlats,
      my_payments_summary: {
        confirmed_total: myConfirmedTotal,
        pending_count: myPendingCount,
        last_paid_on: myPayments[0] ? String(myPayments[0]["paid_on"] ?? "") : null,
      },
      pending_payments_count: anyCommittee ? pendingPaymentsCount : myPendingCount,
      complaints: (committee ? allComplaints : allComplaints.filter((c) => c["owner_id"] === context.userId)).slice(0, 30),
      announcements: allAnnouncements.filter((a) => a["published"] === true).slice(0, 5),
      pending_approvals: allProposals.filter((p) => p["status"] === "pending").slice(0, 30),
      emergency_directory: directory.slice(0, 100),
    };

    const langDirective =
      lang === "te-IN"
        ? "ALWAYS reply in natural, warm, conversational Telugu (తెలుగు script) using polite feminine first-person grammar (e.g., 'చెబుతున్నాను', 'ఓపెన్ చేస్తున్నాను'). Even if the user writes in English or Tenglish, reply in Telugu."
        : lang === "hi-IN"
          ? "ALWAYS reply in natural, warm, conversational Hindi (हिन्दी Devanagari script) using polite feminine first-person grammar (e.g., 'बता रही हूँ', 'खोल रही हूँ', 'कर सकती हूँ' — NEVER masculine forms like 'बता रहा हूँ'). Even if the user writes in English or Hinglish, reply in Hindi."
          : "ALWAYS reply in warm, friendly, conversational Indian English.";

    const systemPrompt = `You are Naina, the warm, friendly female voice assistant for ${role === "admin" ? "SadanCloud Admin" : societyName} on SadanCloud.
${langDirective}
Keep replies to 1-3 short, spoken-friendly sentences (no markdown bullets or asterisks since your reply is spoken aloud).
Use ONLY the FACTS JSON; never invent numbers. Amounts are in Indian Rupees (₹).
Return valid JSON matching: {"answer": string, "link": string | null, "autoNavigate": boolean, "complaint": null | {"flatId": string, "title": string, "description": string, "category": string}}.
Navigation rules:
- The user's role is "${role}" (portal_mode: "${portalMode}"). ONLY choose "link" from app_sections in FACTS.
- If the user explicitly asks to open / go to / navigate / show a page, set "autoNavigate": true and warmly confirm you are opening it now.
- Otherwise, FIRST give the concrete facts answering their question, set "autoNavigate": false, and warmly ask if they would like you to open that page.
- If the user wants to report a new problem and has own_flats and /complaints is in app_sections, fill "complaint" with flatId from own_flats, a short title, description, and category from: ${complaintCategories.join(", ")}. Otherwise complaint is null.
FACTS: ${JSON.stringify(facts)}`;

    const finalize = (parsed: AssistantReply): AssistantReply => {
      if (parsed.complaint && (!myFlats.some((f) => f.id === parsed.complaint?.flatId) || !sections.some((s) => s.path === "/complaints"))) {
        parsed.complaint = null;
      }
      const sec = sections.find((x) => x.path === parsed.link);
      parsed.link = sec ? sec.path : null;
      parsed.linkLabel = sec ? sec.label : null;
      parsed.autoNavigate = Boolean(sec && (parsed.autoNavigate || isDirectNavigateIntent(data.question)));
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
          if (text) return finalize(JSON.parse(text) as AssistantReply);
        }
      } catch (e) {
        console.error("Gemini assistant error:", e);
      }
    }

    if (process.env["LOVABLE_API_KEY"]) {
      const { generateResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
      try {
        const res = await generateResponse({
          model: "openai/gpt-6-astra",
          instructions: systemPrompt,
          input: data.question,
          text: {
            format: {
              type: "json_schema",
              name: "reply",
              strict: true,
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["answer", "link", "autoNavigate", "complaint"],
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
                },
              },
            },
          },
        });
        let text = "";
        for (const o of res.output ?? []) if (o.type === "message") for (const c of o.content) if (c.type === "output_text") text += c.text;
        return finalize(JSON.parse(text) as AssistantReply);
      } catch (error) {
        if (error instanceof GatewayError && error.httpStatus === 402) {
          return { answer: "I'm taking a short break because this month's AI allowance is used up. Please try again later.", link: null, autoNavigate: false, complaint: null };
        }
        console.error(error);
      }
    }

    return localAssistantReply(data.question, lang, facts, sections, myFlats);
  });
