import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { fsGetDoc, fsQueryEqual } from "@/integrations/firebase/firestore-rest.server";
import { getCloudPlatformAccessToken } from "@/integrations/firebase/admin-rest.server";
import { complaintCategories } from "@/lib/complaint-rules";

export type AssistantLang = "en-IN" | "te-IN" | "hi-IN";

const langSchema = z.enum(["en-IN", "te-IN", "hi-IN"]).default("en-IN");

const input = z.object({
  question: z.string().trim().min(1).max(1000),
  lang: langSchema.optional(),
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

// Every page Naina may send people to. "committee" pages are only offered to committee roles.
export const assistantSections: { path: string; label: string; about: string; committee?: boolean }[] = [
  { path: "/dashboard", label: "Dashboard", about: "overview of dues, collections, announcements and alerts" },
  { path: "/my-flat", label: "My Flat", about: "your flat details, occupancy and tenant info" },
  { path: "/my-maintenance", label: "My Maintenance", about: "your monthly dues and statement" },
  { path: "/my-payments", label: "My Payments", about: "your payments, UPI pay and receipt downloads" },
  { path: "/my-tenants", label: "My Tenants", about: "your tenant details" },
  { path: "/complaints", label: "Complaints", about: "raise and track complaints" },
  { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
  { path: "/polls", label: "Polls & Voting", about: "vote in society polls" },
  { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital and other phone numbers" },
  { path: "/documents", label: "Documents", about: "society files: agreements, AMC contracts, bills, certificates, minutes" },
  { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log and AMC dates" },
  { path: "/profile", label: "Profile & Settings", about: "your name, password, Owner PIN and notifications" },
  { path: "/flats", label: "Flats & Residents", about: "all flats, owners, tenants and logins", committee: true },
  { path: "/maintenance", label: "Maintenance", about: "maintenance of all flats", committee: true },
  { path: "/payments", label: "Payments", about: "record and confirm payments, UPI setup", committee: true },
  { path: "/expenses", label: "Expenses", about: "society expenses and bills", committee: true },
  { path: "/fund", label: "Corpus Fund", about: "society fund balance and history", committee: true },
  { path: "/approvals", label: "Approvals", about: "pending approvals and history", committee: true },
  { path: "/settings", label: "Settings", about: "maintenance rate and reminder settings", committee: true },
];

export type AssistantReply = {
  answer: string;
  link: string | null;
  linkLabel?: string | null;
  autoNavigate?: boolean;
  complaint: { flatId: string; title: string; description: string; category: (typeof complaintCategories)[number] } | null;
};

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
  view.setUint16(20, 1, true); // PCM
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

const CLOUD_TTS_VOICES: Record<AssistantLang, string[]> = {
  "en-IN": ["en-IN-Neural2-A", "en-IN-Wavenet-A", "en-IN-Standard-A"],
  "te-IN": ["te-IN-Standard-A"],
  "hi-IN": ["hi-IN-Neural2-A", "hi-IN-Wavenet-A", "hi-IN-Standard-A"],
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
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: lang, name: voiceName, ssmlGender: "FEMALE" },
          audioConfig: { audioEncoding: "MP3", speakingRate: 0.98, pitch: 0.5 },
        }),
        signal: AbortSignal.timeout(7_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { audioContent?: string };
        if (json.audioContent) {
          return { ok: true, mimeType: "audio/mpeg", audioBase64: json.audioContent, provider: "cloud-tts" };
        }
      } else if (res.status === 403 || res.status === 401) {
        // API not enabled or unauthorized on this project; skip trying more voices.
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

/** Synthesizes Naina's warm Indian female voice on the server (Cloud TTS -> Gemini TTS) so EN/TE/HI work identically on iOS, Android, and desktop. */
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

function isAffirmative(q: string): boolean {
  const s = q.trim().toLowerCase().replace(/[.!?,]/g, "");
  return /^(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|open|open it|take me|take me there|do it|haan|ha|han|ji|ji haan|theek hai|thik hai|kholo|khol do|हाँ|हां|जी|जी हाँ|ठीक है|खोलो|खोल दो|అవును|సరే|ఓపెన్|ఓపెన్ చేయి|చూపించు|avunu|sare|open cheyi|yes please)$/.test(
    s,
  );
}

function isDirectNavigateIntent(q: string): boolean {
  return /(open|go to|take me|navigate|show me|visit|launch|switch to|ఓపెన్|చూపించు|వెళ్ళు|తీసుకెళ్ళు|खोलो|खोलें|दिखाओ|दिखाएं|ले चलो|जाओ|kholo|dikhao|open cheyi)/i.test(
    q,
  );
}

function localizedOpeningMessage(lang: AssistantLang, label: string): string {
  if (lang === "te-IN") return `తప్పకుండా! ఇప్పుడే ${label} పేజీని ఓపెన్ చేస్తున్నాను.`;
  if (lang === "hi-IN") return `बिल्कुल! मैं अभी ${label} पेज खोल रही हूँ।`;
  return `Sure! Opening ${label} for you right now.`;
}

function askOpenSuffix(lang: AssistantLang, label: string): string {
  if (lang === "te-IN") return ` నేను మీ కోసం ${label} పేజీని ఓపెన్ చేయాలా?`;
  if (lang === "hi-IN") return ` क्या मैं आपके लिए ${label} पेज खोल दूँ?`;
  return ` Would you like me to open ${label} for you?`;
}

function localAssistantReply(
  question: string,
  lang: AssistantLang,
  facts: {
    society_name: string;
    user_name: string;
    app_sections: { path: string; label: string; about: string }[];
    documents_on_documents_page: Array<Record<string, unknown>>;
    financial_reports_on_reports_page: Array<Record<string, unknown>>;
    own_flats: { id: string; flat_number: string }[];
    flat_accounts: Array<Record<string, unknown>>;
    my_payments_summary: { confirmed_total: number; pending_count: number; last_paid_on: string | null };
    pending_payments_count: number;
    complaints: Array<Record<string, unknown>>;
    announcements: Array<Record<string, unknown>>;
    pending_approvals: Array<Record<string, unknown>>;
    emergency_directory: Array<Record<string, unknown>>;
  },
  sections: { path: string; label: string; about: string }[],
  myFlats: { id: string; flat_number: string }[],
): AssistantReply {
  const q = question.toLowerCase();
  const autoNav = isDirectNavigateIntent(q);
  const pick = (path: string) => sections.find((s) => s.path === path) ?? null;
  const reply = (en: string, te: string, hi: string, path: string | null): AssistantReply => {
    const sec = path ? pick(path) : null;
    const base = lang === "te-IN" ? te : lang === "hi-IN" ? hi : en;
    const answer = sec ? (autoNav ? `${base} ${localizedOpeningMessage(lang, sec.label)}` : `${base}${askOpenSuffix(lang, sec.label)}`) : base;
    return {
      answer,
      link: sec ? sec.path : null,
      linkLabel: sec ? sec.label : null,
      autoNavigate: Boolean(sec && autoNav),
      complaint: null,
    };
  };

  // Dashboard / Home
  if (/(dashboard|home|overview|summary|డాష్|హోమ్|डैशबोर्ड|होम)/.test(q)) {
    const openCmp = facts.complaints.filter((c) => c["status"] !== "resolved" && c["status"] !== "closed").length;
    return reply(
      `Here's a quick summary for ${facts.society_name}: ${facts.announcements.length} active announcements and ${openCmp} open complaints.`,
      `${facts.society_name} కోసం సారాంశం: ${facts.announcements.length} ప్రకటనలు మరియు ${openCmp} ఓపెన్ ఫిర్యాదులు ఉన్నాయి.`,
      `${facts.society_name} का सारांश: ${facts.announcements.length} घोषणाएँ और ${openCmp} खुली शिकायतें हैं।`,
      "/dashboard",
    );
  }

  // Emergency directory
  if (/(phone|number|contact|watchman|security|plumber|electrician|hospital|police|carpenter|directory|emergency|ఫోన్|నంబర్|వాచ్‌మన్|ప్లంబర్|ఎలక్ట్రీషియన్|फोन|नंबर|वॉचमैन|प्लंबर|इलेक्ट्रीशियन|इमरजेंसी)/.test(q)) {
    const match = facts.emergency_directory.find((d) => {
      const hay = `${String(d["role"] ?? "")} ${String(d["name"] ?? "")} ${String(d["notes"] ?? "")}`.toLowerCase();
      return q.split(/\s+/).some((w) => w.length > 2 && hay.includes(w));
    });
    if (match) {
      const contact = `${String(match["name"] ?? match["role"] ?? "Contact")}: ${String(match["phone"] ?? "—")}${match["notes"] ? ` (${String(match["notes"])})` : ""}`;
      return reply(
        `${contact}.`,
        `${contact}.`,
        `${contact}।`,
        "/directory",
      );
    }
    const cnt = facts.emergency_directory.length;
    return reply(
      cnt ? `There are ${cnt} contacts in the Emergency Directory.` : "No emergency contacts have been added yet.",
      cnt ? `ఎమర్జెన్సీ డైరెక్టరీలో ${cnt} నంబర్లు ఉన్నాయి.` : "ఇంకా ఎమర్జెన్సీ నంబర్లు జోడించబడలేదు.",
      cnt ? `इमरजेंसी डायरेक्टरी में ${cnt} नंबर उपलब्ध हैं।` : "अभी तक कोई इमरजेंसी नंबर नहीं जोड़ा गया है।",
      "/directory",
    );
  }

  // Approvals
  if (/(approval|approve|pending|ఆమోద|పెండింగ్|अनुमोदन|अप्रूवल)/.test(q) && pick("/approvals")) {
    const count = facts.pending_approvals.length;
    return reply(
      count ? `There ${count === 1 ? "is 1 pending approval" : `are ${count} pending approvals`} waiting for review.` : "There are no pending approvals right now.",
      count ? `సమీక్ష కోసం ${count} పెండింగ్ అప్రూవల్స్ ఉన్నాయి.` : "ప్రస్తుతం పెండింగ్ అప్రూవల్స్ ఏవీ లేవు.",
      count ? `समीक्षा के लिए ${count} पेंडिंग अप्रूवल हैं।` : "अभी कोई पेंडिंग अप्रूवल नहीं है।",
      "/approvals",
    );
  }

  // Complaints
  if (/(complaint|issue|problem|leak|broken|repair|ఫిర్యాదు|సమస్య|లీక్|రిపేర్|शिकायत|समस्या|लीक|मरम्मत)/.test(q)) {
    const open = facts.complaints.filter((c) => c["status"] !== "resolved" && c["status"] !== "closed").length;
    if (/(report|raise|new|submit|file|నమోదు|కొత్త|दर्ज|नई)/.test(q) && myFlats[0]) {
      const ans =
        lang === "te-IN"
          ? `ఫ్లాట్ ${myFlats[0].flat_number} కోసం ఫిర్యాదు డ్రాఫ్ట్ సిద్ధం చేశాను. దయచేసి క్రింద తనిఖీ చేసి సబ్మిట్ చేయండి.`
          : lang === "hi-IN"
            ? `मैंने फ्लैट ${myFlats[0].flat_number} के लिए शिकायत का ड्राफ्ट तैयार कर दिया है। कृपया नीचे जांच कर सबमिट करें।`
            : `I've prepared a complaint draft for Flat ${myFlats[0].flat_number}. Please review and tap Submit below.`;
      return {
        answer: ans,
        link: "/complaints",
        linkLabel: "Complaints",
        autoNavigate: false,
        complaint: {
          flatId: myFlats[0].id,
          title: question.slice(0, 80),
          description: question,
          category: "Other",
        },
      };
    }
    const latest = facts.complaints[0];
    const latestTitle = latest ? String(latest["title"] ?? "Complaint") : "";
    return reply(
      `There ${open === 1 ? "is 1 open complaint" : `are ${open} open complaints`}${latestTitle ? `. Latest: "${latestTitle}"` : ""}.`,
      `ప్రస్తుతం ${open} ఓపెన్ ఫిర్యాదులు ఉన్నాయి${latestTitle ? `. తాజా ఫిర్యాదు: "${latestTitle}"` : ""}.`,
      `अभी ${open} खुली शिकायतें हैं${latestTitle ? `। नवीनतम: "${latestTitle}"` : ""}।`,
      "/complaints",
    );
  }

  // Announcements
  if (/(announce|notice|meeting|event|ప్రకటన|నోటీస్|మీటింగ్|घोषणा|नोटिस|मीटिंग)/.test(q)) {
    const latest = facts.announcements[0];
    const title = latest ? String(latest["title"] ?? "Notice") : "";
    return reply(
      title ? `Latest announcement: "${title}".` : "There are no published announcements right now.",
      title ? `తాజా ప్రకటన: "${title}".` : "ప్రస్తుతం కొత్త ప్రకటనలు ఏవీ లేవు.",
      title ? `नवीनतम घोषणा: "${title}"।` : "अभी कोई प्रकाशित घोषणा नहीं है।",
      "/announcements",
    );
  }

  // Polls
  if (/(poll|vote|పోల్|ఓటు|पोल|वोट)/.test(q)) {
    return reply(
      "You can view and vote on society polls in Polls & Voting.",
      "సొసైటీ పోల్స్‌లో మీరు ఓటు వేయవచ్చు.",
      "आप पोल्स और वोटिंग में सोसायटी के वोट में भाग ले सकते हैं।",
      "/polls",
    );
  }

  // Maintenance / Payments / Dues / Receipts
  if (/(pay|upi|receipt|maintenance|due|bill|బిల్|మెయింటెనెన్స్|చెల్లింపు|రసీదు|డ్యూ|भुगतान|रसीद|मेंटेनेंस|बकाया|बिल)/.test(q)) {
    const wantsMaint = /(maintenance|due|statement|మెయింటెనెన్స్|డ్యూ|मेंटेनेंस|बकाया)/.test(q);
    const target = wantsMaint
      ? (pick("/my-maintenance") ? "/my-maintenance" : "/maintenance")
      : (pick("/my-payments") ? "/my-payments" : "/payments");
    const flatList = myFlats.map((f) => f.flat_number).join(", ");
    const paid = facts.my_payments_summary.confirmed_total;
    const pend = facts.my_payments_summary.pending_count;
    return reply(
      flatList
        ? `For your flat (${flatList}), confirmed payments recorded total ₹${paid.toLocaleString("en-IN")}${pend ? ` with ${pend} pending confirmation` : ""}.`
        : `${facts.society_name} has ${facts.flat_accounts.length} flats${facts.pending_payments_count ? ` and ${facts.pending_payments_count} payments pending confirmation` : ""}.`,
      flatList
        ? `మీ ఫ్లాట్ (${flatList}) కోసం ₹${paid.toLocaleString("en-IN")} చెల్లింపులు నమోదయ్యాయి${pend ? ` (${pend} పెండింగ్‌లో ఉన్నాయి)` : ""}.`
        : `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు ఉన్నాయి.`,
      flatList
        ? `आपके फ्लैट (${flatList}) के लिए ₹${paid.toLocaleString("en-IN")} का भुगतान दर्ज है${pend ? ` और ${pend} पुष्टि के लिए पेंडिंग हैं` : ""}।`
        : `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट दर्ज हैं।`,
      target,
    );
  }

  // Expenses / Corpus Fund
  if (/(expense|spend|fund|corpus|ఖర్చు|ఫండ్|खर्च|फंड|कॉर्पस)/.test(q)) {
    const target = /(fund|corpus|ఫండ్|फंड|कॉर्पस)/.test(q) && pick("/fund") ? "/fund" : (pick("/expenses") ? "/expenses" : "/dashboard");
    return reply(
      "You can check society expenses and Corpus Fund history directly.",
      "సొసైటీ ఖర్చులు మరియు కార్పస్ ఫండ్ వివరాలను ఇక్కడ చూడవచ్చు.",
      "आप सोसायटी के खर्च और कॉर्पस फंड का पूरा विवरण यहाँ देख सकते हैं।",
      target,
    );
  }

  // Documents / Equipment
  if (/(document|file|report|amc|equipment|lift|generator|డాక్యుమెంట్|ఫైల్|రిపోర్ట్|లిఫ్ట్|दस्तावेज़|रिपोर्ट|लिफ्ट)/.test(q)) {
    if (/(amc|equipment|generator|motor|lift|లిఫ్ట్|लिफ्ट)/.test(q)) {
      return reply(
        "Equipment & AMC tracks lift, motor, and generator service dates.",
        "లిఫ్ట్, మోటార్ మరియు జనరేటర్ సర్వీస్ వివరాలను ఇక్కడ చూడవచ్చు.",
        "लिफ्ट, मोटर और जनरेटर के सर्विस व AMC विवरण यहाँ उपलब्ध हैं।",
        "/equipment",
      );
    }
    return reply(
      `There are ${facts.documents_on_documents_page.length} society files and ${facts.financial_reports_on_reports_page.length} financial reports available.`,
      `${facts.documents_on_documents_page.length} సొసైటీ ఫైళ్ళు మరియు ${facts.financial_reports_on_reports_page.length} ఆర్థిక నివేదికలు అందుబాటులో ఉన్నాయి.`,
      `${facts.documents_on_documents_page.length} सोसायटी दस्तावेज़ और ${facts.financial_reports_on_reports_page.length} वित्तीय रिपोर्ट उपलब्ध हैं।`,
      "/documents",
    );
  }

  // Flats / Tenants / Owners
  if (/(flat|resident|tenant|owner|ఫ్లాట్|అద్దె|టెనెంట్|ओनर|फ्लैट|किराएदार)/.test(q)) {
    const wantsTenants = /(tenant|rent|అద్దె|టెనెంట్|किराएदार)/.test(q);
    const target = wantsTenants && pick("/my-tenants") ? "/my-tenants" : pick("/flats") ? "/flats" : "/my-flat";
    const flatList = myFlats.map((f) => f.flat_number).join(", ");
    return reply(
      flatList ? `Your linked flat${myFlats.length > 1 ? "s are" : " is"} ${flatList}.` : `${facts.society_name} has ${facts.flat_accounts.length} flats.`,
      flatList ? `మీ ఫ్లాట్: ${flatList}.` : `${facts.society_name} లో ${facts.flat_accounts.length} ఫ్లాట్లు ఉన్నాయి.`,
      flatList ? `आपका फ्लैट: ${flatList}।` : `${facts.society_name} में ${facts.flat_accounts.length} फ्लैट हैं।`,
      target,
    );
  }

  // Profile / Settings / Password / PIN
  if (/(setting|reminder|profile|password|pin|account|సెట్టింగ్|ప్రొఫైల్|పాస్‌వర్డ్|అకౌంట్|सेटिंग|प्रोफ़ाइल|पासवर्ड|अकाउंट)/.test(q)) {
    const wantsProfile = /(profile|password|pin|account|ప్రొఫైల్|పాస్‌వర్డ్|అకౌంట్|प्रोफ़ाइल|पासवर्ड|अकाउंट)/.test(q);
    const target = wantsProfile ? "/profile" : pick("/settings") ? "/settings" : "/profile";
    return reply(
      "You can manage your profile, password, Owner PIN, and notifications here.",
      "మీ ప్రొఫైల్, పాస్‌వర్డ్ మరియు నోటిఫికేషన్ సెట్టింగ్స్ ఇక్కడ మార్చుకోవచ్చు.",
      "आप यहाँ से अपनी प्रोफ़ाइल, पासवर्ड, ओनर पिन और नोटिफिकेशन बदल सकते हैं।",
      target,
    );
  }

  // Fallback warm greeting / guide
  return reply(
    `Hi ${facts.user_name}! I'm Naina, your ${facts.society_name} assistant. Ask me about your dashboard, maintenance dues, payments, complaints, announcements, or emergency contacts — I can also open any page for you!`,
    `నమస్కారం ${facts.user_name}! నేను నైనా, మీ ${facts.society_name} అసిస్టెంట్. మీ డాష్‌బోర్డ్, మెయింటెనెన్స్, చెల్లింపులు, ఫిర్యాదులు లేదా ఎమర్జెన్సీ నంబర్ల గురించి అడగండి — నేను ఏ పేజీనైనా ఓపెన్ చేసి సహాయం చేయగలను!`,
    `नमस्ते ${facts.user_name}! मैं नैना हूँ, आपकी ${facts.society_name} असिस्टेंट। आप मुझसे डैशबोर्ड, मेंटेनेंस, भुगतान, शिकायतों या इमरजेंसी नंबरों के बारे में पूछ सकते हैं — मैं आपके लिए कोई भी पेज खोल सकती हूँ!`,
    null,
  );
}

// Read-only helper: every lookup runs as the signed-in user with society_id filtering, so database rules enforce isolation.
export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data, context }): Promise<AssistantReply> => {
    const lang: AssistantLang = data.lang ?? "en-IN";
    const token = context.firebaseToken;
    const [roleDoc, profileDoc] = await Promise.all([
      fsGetDoc(token, `user_roles/${context.userId}`).catch(() => null),
      fsGetDoc(token, `profiles/${context.userId}`).catch(() => null),
    ]);
    const role = extractRole(roleDoc);
    const roleList = [role];
    const committee = ["admin", "president", "secretary"].includes(role);
    const anyCommittee = role !== "resident";
    const sections = assistantSections.filter((x) => !x.committee || anyCommittee);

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

    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const societyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"].trim() : null;

    const scoped = (col: string) =>
      societyId ? fsQueryEqual(token, col, "society_id", societyId).catch(() => []) : Promise.resolve([]);

    const [rawFlats, rawPayments, rawComplaints, rawAnnouncements, rawProposals, societyDoc, rawDirectory, rawFiles, rawReports] =
      await Promise.all([
        scoped("flats"),
        scoped("payments"),
        scoped("complaints"),
        scoped("announcements"),
        committee ? scoped("change_proposals") : Promise.resolve([]),
        societyId ? fsGetDoc(token, `societies/${societyId}`).catch(() => null) : Promise.resolve(null),
        scoped("society_directory"),
        scoped("society_files"),
        anyCommittee ? scoped("financial_reports") : Promise.resolve([]),
      ]);

    const allFlats = rawFlats.filter((f) => belongsToSociety(f["society_id"], societyId));
    const allPayments = rawPayments.filter((p) => belongsToSociety(p["society_id"], societyId));
    const allComplaints = rawComplaints.filter((c) => belongsToSociety(c["society_id"], societyId));
    const allAnnouncements = rawAnnouncements.filter((a) => belongsToSociety(a["society_id"], societyId));
    const allProposals = rawProposals.filter((p) => belongsToSociety(p["society_id"], societyId));
    const directory = rawDirectory.filter((d) => belongsToSociety(d["society_id"], societyId));
    const files = rawFiles.filter((f) => belongsToSociety(f["society_id"], societyId));
    const reports = rawReports.filter((r) => belongsToSociety(r["society_id"], societyId));

    const societyName = (typeof societyDoc?.["name"] === "string" ? societyDoc["name"].trim() : "") || "your apartment society";
    const myFlats = allFlats
      .filter((f) => f["resident_user_id"] === context.userId)
      .map((f) => ({ id: String(f["id"]), flat_number: String(f["flat_number"] ?? "") }));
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

    const facts = {
      society_name: societyName,
      user_name: firstName,
      app_sections: sections.map(({ path, label, about }) => ({ path, label, about })),
      documents_on_documents_page: files.slice(0, 60),
      financial_reports_on_reports_page: reports.slice(0, 20),
      today,
      roles: roleList,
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

    const systemPrompt = `You are Naina, the warm, friendly female voice assistant for ${societyName} on SadanCloud.
${langDirective}
Keep replies to 1-3 short, spoken-friendly sentences (no markdown bullets or asterisks since your reply is spoken aloud).
Use ONLY the FACTS JSON; never invent numbers. Amounts are in Indian Rupees (₹).
Return valid JSON matching: {"answer": string, "link": string | null, "autoNavigate": boolean, "complaint": null | {"flatId": string, "title": string, "description": string, "category": string}}.
Navigation rules:
- Whenever the user asks about their account, dashboard, dues, payments, complaints, profile, flats, announcements, polls, documents, expenses, or settings, set "link" to the exact best matching path from app_sections.
- If the user explicitly asks to open / go to / navigate / show a page (e.g. "open my dashboard", "take me to payments", "డాష్‌బోర్డ్ ఓపెన్ చేయి", "डैशबोर्ड खोलो"), set "autoNavigate": true and give a warm confirmation that you are opening it now.
- Otherwise, FIRST give the concrete facts answering their question, set "autoNavigate": false, and warmly ask if they would like you to open that page.
- If the user wants to report a new problem, fill "complaint" with flatId from own_flats (null if own_flats is empty), a short title, description in their words, and category from: ${complaintCategories.join(", ")}. Otherwise complaint is null.
- "link" MUST be a path from app_sections or null.
FACTS: ${JSON.stringify(facts)}`;

    const finalize = (parsed: AssistantReply): AssistantReply => {
      if (parsed.complaint && !myFlats.some((f) => f.id === parsed.complaint?.flatId)) parsed.complaint = null;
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
