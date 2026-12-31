import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { MessageCircle, Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import { addDoc, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import {
  askAssistant,
  getVoiceConfig,
  synthesizeNainaSpeech,
  transcribeNainaSpeech,
  type AssistantLang,
  type AssistantReply,
} from "@/lib/assistant.functions";
import { pickBestRecognitionAlternative, resolveAssistantDestination } from "@/lib/assistant-logic";
import { NainaAgentIcon } from "@/components/naina-icon";
import { SadanChatPanel } from "@/components/sadan-chat-panel";
import { getSocietyChatSeenAt, markSocietyChatSeen } from "@/lib/chat";
import { triggerPush } from "@/lib/push-client";
import { safeLocalGet, safeLocalSet } from "@/lib/safe-storage";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { usePortalMode } from "@/lib/portal-mode";
import { societyPath, stripSocietySlug, useActiveSocietySlug } from "@/lib/society-url";

type Msg = {
  from: "you" | "helper";
  text: string;
  reply?: AssistantReply | undefined;
  skipPendingNav?: boolean;
};
type RecognitionResultItem = ArrayLike<{ transcript: string; confidence?: number }> & { isFinal?: boolean };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  start: () => void;
  stop: () => void;
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onresult: ((e: { results: ArrayLike<RecognitionResultItem> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
};

const languages: ReadonlyArray<readonly [AssistantLang, string]> = [
  ["en-IN", "English"],
  ["te-IN", "తెలుగు"],
  ["hi-IN", "हिन्दी"],
];

const LANG_STORAGE_KEY = "sadan.naina.lang";
const VOICE_STORAGE_KEY = "sadan.naina.voice";

// Minimal 1-sample silent WAV used to unlock HTMLAudioElement playback on iOS Safari during a user tap.
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

const UI_COPY: Record<
  AssistantLang,
  {
    greeting: (name: string) => string;
    tenantGreeting: (name: string) => string;
    placeholder: string;
    startingMic: string;
    listening: string;
    recordingHint: string;
    transcribing: string;
    thinking: string;
    openLabel: (label: string) => string;
    submitComplaint: string;
    complaintSubmitted: string;
    saveExpense: string;
    expenseSaved: string;
    genericError: string;
    chips: {
      admin: readonly string[];
      committee: readonly string[];
      resident: readonly string[];
      tenant: readonly string[];
    };
  }
> = {
  "en-IN": {
    greeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! I'm Naina, your friendly society assistant. Ask about your dashboard, dues, payments, complaints, or say "open Dashboard" and I'll take you right there!`,
    tenantGreeting: (name) =>
      `Hi${name ? ` ${name}` : ""}! I'm Naina. Ask me about your rented flat's monthly maintenance dues, payment receipts, UPI steps, or latest announcements!`,
    placeholder: "Type or tap the mic…",
    startingMic: "Starting mic… hold a second",
    listening: "Listening… speak now",
    recordingHint: "Recording… tap mic to send",
    transcribing: "Understanding voice…",
    thinking: "Naina is thinking…",
    openLabel: (label) => `Open ${label} →`,
    submitComplaint: "Submit complaint",
    complaintSubmitted: "Your complaint has been submitted! The committee has been notified.",
    saveExpense: "Save expense",
    expenseSaved: "Saved to My Daily Expenses!",
    genericError: "Sorry, I couldn't answer just now. Please try again.",
    chips: {
      admin: ["Open Societies", "Admin Dashboard", "Technical Support", "Website Renewal"],
      committee: ["Open Dashboard", "Add ₹350 for groceries", "Open Payments", "Pending approvals"],
      resident: ["Open Dashboard", "Add ₹350 for groceries", "My maintenance dues", "Emergency numbers"],
      tenant: ["My maintenance dues", "Announcements"],
    },
  },
  "te-IN": {
    greeting: (name) =>
      `నమస్కారం${name ? ` ${name}` : ""}! నేను నైనా, మీ సొసైటీ అసిస్టెంట్. మీ డాష్‌బోర్డ్, మెయింటెనెన్స్, చెల్లింపులు లేదా ఫిర్యాదుల గురించి అడగండి — లేదా "డాష్‌బోర్డ్ ఓపెన్ చేయి" అని చెప్పండి!`,
    tenantGreeting: (name) =>
      `నమస్కారం${name ? ` ${name}` : ""}! నేను నైనా. మీ అద్దె ఫ్లాట్ మెయింటెనెన్స్ డ్యూస్, రసీదులు, UPI చెల్లింపు లేదా ప్రకటనల గురించి అడగండి!`,
    placeholder: "టైప్ చేయండి లేదా మైక్ నొక్కండి…",
    startingMic: "మైక్ ఆన్ అవుతోంది… ఒక్క క్షణం",
    listening: "వింటున్నాను… ఇప్పుడు మాట్లాడండి",
    recordingHint: "రికార్డ్ అవుతోంది… పంపడానికి మైక్ నొక్కండి",
    transcribing: "వాయిస్ అర్థం చేసుకుంటోంది…",
    thinking: "నైనా ఆలోచిస్తోంది…",
    openLabel: (label) => `${label} ఓపెన్ చేయి →`,
    submitComplaint: "ఫిర్యాదు సబ్మిట్ చేయండి",
    complaintSubmitted: "మీ ఫిర్యాదు నమోదైంది! కమిటీకి తెలియజేశాము.",
    saveExpense: "ఖర్చు సేవ్ చేయండి",
    expenseSaved: "మీ డైలీ ఖర్చులలో సేవ్ చేయబడింది!",
    genericError: "క్షమించండి, ఇప్పుడే సమాధానం ఇవ్వలేకపోయాను. మళ్ళీ ప్రయత్నించండి.",
    chips: {
      admin: ["సొసైటీలు ఓపెన్ చేయి", "డాష్‌బోర్డ్ ఓపెన్ చేయి", "టెక్నికల్ సపోర్ట్", "లైసెన్స్ రెన్యూవల్"],
      committee: ["డాష్‌బోర్డ్ ఓపెన్ చేయి", "మెయింటెనెన్స్ ఓపెన్ చేయి", "చెల్లింపులు చూపించు", "పెండింగ్ అప్రూవల్స్"],
      resident: ["డాష్‌బోర్డ్ ఓపెన్ చేయి", "నా మెయింటెనెన్స్", "నా ఫిర్యాదులు", "ఎమర్జెన్సీ నంబర్లు"],
      tenant: ["నా మెయింటెనెన్స్", "ప్రకటనలు చూపించు"],
    },
  },
  "hi-IN": {
    greeting: (name) =>
      `नमस्ते${name ? ` ${name}` : ""}! मैं नैना हूँ, आपकी सोसायटी असिस्टेंट। मुझसे अपने डैशबोर्ड, मेंटेनेंस, भुगतान या शिकायतों के बारे में पूछें — या बस बोलें "डैशबोर्ड खोलो"!`,
    tenantGreeting: (name) =>
      `नमस्ते${name ? ` ${name}` : ""}! मैं नैना हूँ। अपने किराए के फ्लैट का मेंटेनेंस बकाया, रसीदें, UPI भुगतान या सोसायटी की घोषणाओं के बारे में पूछ सकती हैं!`,
    placeholder: "टाइप करें या माइक दबाएं…",
    startingMic: "माइक शुरू हो रहा है… एक सेकंड रुकें",
    listening: "सुन रही हूँ… अब बोलें",
    recordingHint: "रिकॉर्डिंग… भेजने के लिए माइक दबाएं",
    transcribing: "आवाज़ समझ रही हूँ…",
    thinking: "नैना सोच रही है…",
    openLabel: (label) => `${label} खोलें →`,
    submitComplaint: "शिकायत सबमिट करें",
    complaintSubmitted: "आपकी शिकायत दर्ज हो गई है! कमेटी को सूचित कर दिया गया है।",
    saveExpense: "खर्च सेव करें",
    expenseSaved: "आपके दैनिक खर्च में सेव हो गया!",
    genericError: "माफ़ कीजिए, अभी जवाब नहीं दे सकी। कृपया फिर से कोशिश करें।",
    chips: {
      admin: ["सोसायटीज़ खोलो", "डैशबोर्ड खोलो", "टेक्निकल सपोर्ट", "लाइसेंस नवीनीकरण"],
      committee: ["डैशबोर्ड खोलो", "मेंटेनेंस खोलो", "भुगतान दिखाओ", "पेंडिंग अप्रूवल"],
      resident: ["डैशबोर्ड खोलो", "मेरा मेंटेनेंस", "मेरी शिकायतें", "इमरजेंसी नंबर"],
      tenant: ["मेरा मेंटेनेंस", "घोषणाएँ दिखाओ"],
    },
  },
};

function readInitialLang(): AssistantLang {
  if (typeof window === "undefined") return "en-IN";
  const saved = safeLocalGet(LANG_STORAGE_KEY);
  return saved === "te-IN" || saved === "hi-IN" || saved === "en-IN" ? saved : "en-IN";
}

function readInitialVoiceOn(): boolean {
  if (typeof window === "undefined") return true;
  return safeLocalGet(VOICE_STORAGE_KEY) !== "false";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      resolve(res.includes(",") ? (res.split(",").pop() ?? "") : res);
    };
    reader.onerror = () => reject(new Error("Could not read audio recording"));
    reader.readAsDataURL(blob);
  });
}

function SadanChatNainaOrbIcon({ className = "size-10" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <path
        d="M9 18C9 11.9 13.9 7 20 7C26.1 7 31 11.9 31 18C31 24.1 26.1 29 20 29H15.5L10.5 32.5V26.8C9.55 24.3 9 21.3 9 18Z"
        fill="#ffffff"
      />
      <path
        d="M12.5 18C12.5 13.6 15.8 10.5 20 10.5C24.2 10.5 27.5 13.6 27.5 18"
        stroke="#0284c7"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="10.5" y="16" width="3.5" height="6" rx="1.75" fill="#0284c7" />
      <rect x="26" y="16" width="3.5" height="6" rx="1.75" fill="#0284c7" />
      <circle cx="17" cy="18.5" r="1.5" fill="#13234a" className="animate-sadan-dot-1" />
      <circle cx="20" cy="18.5" r="1.5" fill="#13234a" className="animate-sadan-dot-2" />
      <circle cx="23" cy="18.5" r="1.5" fill="#13234a" className="animate-sadan-dot-3" />
    </svg>
  );
}

export function VoiceAssistant() {
  const navigate = useNavigate();
  const { pathname: rawPathname } = useLocation();
  const slug = useActiveSocietySlug();
  const cleanPathname = stripSocietySlug(rawPathname, slug);
  const { name, role, userId, societyId } = useSessionRole();
  const portal = usePortalMode();
  const isTenantView = role === "resident" && portal.mode === "tenant";
  const firstName = (name ?? "").trim().split(/\s+/)[0] ?? "";

  const [overlay, setOverlay] = useState<"none" | "naina" | "chat">("none");
  const open = overlay === "naina";
  const setOpen = (next: boolean) => setOverlay(next ? "naina" : "none");
  const [launcherMenuOpen, setLauncherMenuOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const launcherBoxRef = useRef<HTMLDivElement | null>(null);
  const [text, setText] = useState("");
  const [lang, setLang] = useState<AssistantLang>(readInitialLang);
  const [listening, setListening] = useState(false);
  const [startingMic, setStartingMic] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState<boolean>(readInitialVoiceOn);
  const [msgs, setMsgs] = useState<Msg[]>(() => [
    {
      from: "helper",
      text: isTenantView ? UI_COPY[readInitialLang()].tenantGreeting("") : UI_COPY[readInitialLang()].greeting(""),
    },
  ]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  const rec = useRef<Recognition | null>(null);
  const recTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const startReadyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaStopTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unsupportedSpeechLangsRef = useRef<Record<string, boolean>>({});
  const serverAudioReadyRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speechVersion = useRef(0);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;

  // Update the initial welcome message with the user's first name, portal mode, or selected language if no conversation has started yet.
  useEffect(() => {
    setMsgs((prev) => {
      if (prev.length === 1 && prev[0]?.from === "helper" && !prev[0].reply) {
        const welcome = isTenantView ? UI_COPY[lang].tenantGreeting(firstName) : UI_COPY[lang].greeting(firstName);
        return [{ from: "helper", text: welcome }];
      }
      return prev;
    });
  }, [lang, firstName, isTenantView]);

  // Stop active voice recognition, MediaRecorder streams, and speech synthesis cleanly if VoiceAssistant unmounts.
  useEffect(() => {
    return () => {
      clearTimeout(recTimerRef.current);
      clearTimeout(startReadyTimerRef.current);
      clearTimeout(retryTimerRef.current);
      clearTimeout(mediaStopTimerRef.current);
      try {
        rec.current?.stop();
      } catch {
        /* ignore */
      }
      rec.current = null;
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        }
      } catch {
        /* ignore */
      }
      mediaRecorderRef.current = null;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      speechVersion.current += 1;
      if (audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {
          /* ignore */
        }
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void getVoiceConfig()
      .then((cfg) => {
        if (active) serverAudioReadyRef.current = Boolean(cfg.serverAudioTranscription);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy, open]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const sync = () => setVoices(window.speechSynthesis.getVoices());
    sync();
    window.speechSynthesis.addEventListener?.("voiceschanged", sync);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", sync);
  }, []);

  function isIOS() {
    return (
      (typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent)) ||
      (typeof navigator !== "undefined" && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function ensureAudioElement(): HTMLAudioElement | null {
    if (typeof window === "undefined") return null;
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = "auto";
    }
    return audioRef.current;
  }

  // Unlocks both HTMLAudioElement (for server-side Indian female TTS) and speechSynthesis on iOS Safari during a tap gesture.
  function unlockAudio() {
    const audio = ensureAudioElement();
    if (audio) {
      try {
        audio.src = SILENT_WAV_DATA_URI;
        audio.volume = 0;
        const p = audio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            audio.pause();
            audio.volume = 1;
          }).catch(() => {
            audio.volume = 1;
          });
        }
      } catch {
        audio.volume = 1;
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        window.speechSynthesis.speak(u);
      } catch {
        /* ignore */
      }
    }
  }

  function stopSpeaking() {
    speechVersion.current += 1;
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function pickFemaleVoice(
    list: SpeechSynthesisVoice[],
    targetLang: AssistantLang,
  ): { voice: SpeechSynthesisVoice | undefined; matchedFemale: boolean } {
    const exact = list.filter((x) => x.lang.toLowerCase() === targetLang.toLowerCase());
    const prefix = list.filter((x) => x.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
    const pool = exact.length ? exact : prefix;
    if (!pool.length) return { voice: undefined, matchedFemale: false };
    const femaleRe =
      /female|zira|samantha|victoria|karen|veena|lekha|heera|kalpana|swara|shruti|chitra|neerja|priya|aditi|raveena|sangeeta|vani|ananya|kavya|kajal|isha|aria|jenny|natasha|susan|hazel|libby|sonia|google हिन्दी|google తెలుగు|google uk english female|hi-in-x-hia|hi-in-x-cfn|te-in-x-tea|te-in-x-tef/i;
    const maleRe = /\bmale\b|\bman\b|david|mark|george|daniel|rishi|prabhat|madhur|mohan|hemant|ravi|alex|hi-in-x-hid|te-in-x-teb|te-in-x-tem/i;
    const explicitFemale = pool.find((x) => femaleRe.test(x.name));
    if (explicitFemale) return { voice: explicitFemale, matchedFemale: true };
    const nonMale = pool.find((x) => !maleRe.test(x.name));
    if (nonMale) return { voice: nonMale, matchedFemale: false };
    return { voice: pool[0], matchedFemale: false };
  }

  function speakWithBrowser(say: string, targetLang: AssistantLang) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(say);
    u.lang = targetLang;
    const available = voices.length ? voices : window.speechSynthesis.getVoices();
    const { voice, matchedFemale } = pickFemaleVoice(available, targetLang);
    if (voice) u.voice = voice;
    u.pitch = matchedFemale ? 1.05 : 1.15;
    window.speechSynthesis.resume();
    setTimeout(() => window.speechSynthesis.speak(u), isIOS() ? 50 : 0);
  }

  async function speak(say: string, targetLang: AssistantLang) {
    if (!voiceOn || !say.trim()) return;
    stopSpeaking();
    const myVersion = speechVersion.current;
    try {
      const tts = await synthesizeNainaSpeech({ data: { text: say, lang: targetLang } });
      if (myVersion !== speechVersion.current) return;
      if (tts.ok && tts.audioBase64) {
        const audio = ensureAudioElement();
        if (audio) {
          audio.volume = 1;
          audio.src = `data:${tts.mimeType};base64,${tts.audioBase64}`;
          await audio.play();
          return;
        }
      }
    } catch {
      // Fall back to browser speech synthesis below.
    }
    if (myVersion === speechVersion.current) {
      speakWithBrowser(say, targetLang);
    }
  }

  function stopMediaCapture(discard = false) {
    clearTimeout(mediaStopTimerRef.current);
    const mr = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (mr) {
      if (discard) mr.onstop = null;
      try {
        if (mr.state !== "inactive") mr.stop();
      } catch {
        /* ignore */
      }
    }
    if (discard) {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setRecordingAudio(false);
  }

  function stopRecognition() {
    clearTimeout(recTimerRef.current);
    clearTimeout(startReadyTimerRef.current);
    clearTimeout(retryTimerRef.current);
    if (mediaRecorderRef.current || mediaStreamRef.current) {
      stopMediaCapture(true);
    }
    const active = rec.current;
    rec.current = null;
    if (active) {
      active.onstart = null;
      active.onaudiostart = null;
      active.onsoundstart = null;
      active.onresult = null;
      active.onend = null;
      active.onerror = null;
      try {
        active.stop();
      } catch {
        /* ignore */
      }
    }
    setStartingMic(false);
    setListening(false);
  }

  async function startAudioRecording() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMsgs((m) => [
        ...m,
        { from: "helper", text: "Voice recording is not supported on this browser. Please type your question instead." },
      ]);
      return;
    }
    stopSpeaking();
    if (recordingAudio && mediaRecorderRef.current) {
      stopMediaCapture(false);
      return;
    }
    if (startingMic) {
      stopRecognition();
      return;
    }
    stopRecognition();
    setStartingMic(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const preferredMime =
        typeof MediaRecorder.isTypeSupported === "function"
          ? MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
              ? "audio/webm;codecs=opus"
              : MediaRecorder.isTypeSupported("audio/webm")
                ? "audio/webm"
                : ""
          : "";
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.onstart = () => {
        setStartingMic(false);
        setRecordingAudio(true);
        setListening(true);
      };
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        clearTimeout(mediaStopTimerRef.current);
        mediaRecorderRef.current = null;
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setStartingMic(false);
        setRecordingAudio(false);
        setListening(false);
        if (!chunks.length) return;
        const mimeType = recorder.mimeType || preferredMime || "audio/webm";
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 400) return;
        setTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const tr = await transcribeNainaSpeech({ data: { audioBase64, mimeType, lang } });
          if (tr.ok && tr.text) {
            if (busyRef.current) setText(tr.text);
            else void send(tr.text);
          } else {
            setMsgs((m) => [
              ...m,
              {
                from: "helper",
                text:
                  !tr.ok && tr.reason === "no_key"
                    ? "Recorded voice audio needs the free Google AI Studio key (GEMINI_API_KEY) on the server, or you can use your phone keyboard's mic button or type below."
                    : "Could not transcribe voice audio cleanly. Please try speaking again or type your question.",
              },
            ]);
          }
        } catch {
          setMsgs((m) => [
            ...m,
            { from: "helper", text: "Could not process voice audio right now. Please type your question instead." },
          ]);
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      mediaStopTimerRef.current = setTimeout(() => {
        if (mediaRecorderRef.current === recorder && recorder.state !== "inactive") {
          stopMediaCapture(false);
        }
      }, 15_000);
    } catch {
      setStartingMic(false);
      setRecordingAudio(false);
      setListening(false);
      setMsgs((m) => [
        ...m,
        {
          from: "helper",
          text: "Microphone is blocked. Please allow microphone access for this site in your browser settings.",
        },
      ]);
    }
  }

  function listen(retry = 0) {
    if (recordingAudio) {
      stopMediaCapture(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    const canRecord = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
    const preferServerAudio = serverAudioReadyRef.current && canRecord;
    if (!Ctor || isIOS() || unsupportedSpeechLangsRef.current[lang] || preferServerAudio) {
      if (canRecord && serverAudioReadyRef.current) {
        void startAudioRecording();
        return;
      }
      const langName = languages.find(([v]) => v === lang)?.[1] ?? "This language";
      setMsgs((m) => [
        ...m,
        {
          from: "helper",
          text: `${langName} browser voice input is not supported on this device. Please tap your phone keyboard's mic button or type your question below!`,
        },
      ]);
      return;
    }
    stopSpeaking();
    if (startingMic && retry === 0) {
      stopRecognition();
      return;
    }
    if (listening && retry === 0) {
      rec.current?.stop();
      return;
    }
    stopRecognition();
    const r = new Ctor!();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = !isIOS();
    r.maxAlternatives = 3;
    let said = "";
    let sent = false;
    let audioReady = false;
    const markAudioReady = () => {
      if (audioReady) return;
      audioReady = true;
      clearTimeout(startReadyTimerRef.current);
      setStartingMic(false);
      setListening(true);
    };
    r.onaudiostart = markAudioReady;
    r.onsoundstart = markAudioReady;
    r.onstart = () => {
      clearTimeout(startReadyTimerRef.current);
      startReadyTimerRef.current = setTimeout(markAudioReady, 200);
    };
    const finish = () => {
      if (sent) return;
      sent = true;
      clearTimeout(recTimerRef.current);
      clearTimeout(startReadyTimerRef.current);
      r.onresult = null;
      try {
        r.stop();
      } catch {
        /* ignore */
      }
      setStartingMic(false);
      setListening(false);
      const finalSaid = said.trim();
      said = "";
      if (!finalSaid) return;
      if (busyRef.current) {
        setText(finalSaid);
        return;
      }
      void send(finalSaid);
    };
    r.onresult = (e) => {
      if (sent) return;
      markAudioReady();
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      let sawIsFinal = false;
      for (const x of Array.from(e.results)) {
        const alts: string[] = [];
        for (let k = 0; k < x.length; k++) {
          const cand = (x[k]?.transcript ?? "").trim();
          if (cand) alts.push(cand);
        }
        const t = pickBestRecognitionAlternative(alts);
        if (!t) continue;
        if (typeof x.isFinal === "boolean") {
          sawIsFinal = true;
          if (x.isFinal) finalParts.push(t);
          else interimParts.push(t);
        } else {
          const last = interimParts[interimParts.length - 1];
          if (last && t.toLowerCase().startsWith(last.toLowerCase())) interimParts[interimParts.length - 1] = t;
          else if (last && last.toLowerCase().startsWith(t.toLowerCase())) continue;
          else interimParts.push(t);
        }
      }
      said = sawIsFinal ? [...finalParts, ...interimParts].join(" ") : interimParts.join(" ");
      setText(said);
      clearTimeout(recTimerRef.current);
      recTimerRef.current = setTimeout(finish, 2200);
    };
    let retrying = false;
    r.onend = () => {
      if (retrying) return;
      clearTimeout(startReadyTimerRef.current);
      setStartingMic(false);
      setListening(false);
      finish();
    };
    r.onerror = (e) => {
      clearTimeout(recTimerRef.current);
      clearTimeout(startReadyTimerRef.current);
      const err = e?.error;
      if (!said.trim() && err === "language-not-supported" && canRecord && serverAudioReadyRef.current) {
        unsupportedSpeechLangsRef.current[lang] = true;
        retrying = true;
        sent = true;
        setStartingMic(false);
        void startAudioRecording();
        return;
      }
      if (!said.trim() && retry < 1 && (err === "network" || err === "audio-capture" || err === "no-speech")) {
        retrying = true;
        sent = true;
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => listen(retry + 1), 400);
        return;
      }
      setStartingMic(false);
      setListening(false);
      const langName = languages.find(([v]) => v === lang)?.[1] ?? "This language";
      const msg =
        err === "not-allowed" || err === "service-not-allowed"
          ? "Microphone is blocked. Please allow microphone access for this site in your browser settings."
          : err === "language-not-supported"
            ? `${langName} voice typing is not enabled on this device. You can still type in English, Telugu, or Hindi and I will reply in ${langName}!`
            : err === "aborted"
              ? ""
              : err === "network"
                ? "Voice needs internet. Please check your connection and tap the mic again, or type your question."
                : err === "no-speech"
                  ? "I didn't hear anything. Tap the mic, wait for \"Listening…\", then speak clearly."
                  : "Could not hear you clearly. Please tap the mic again or type your question.";
      if (msg) setMsgs((m) => [...m, { from: "helper", text: msg }]);
    };
    rec.current = r;
    setStartingMic(true);
    try {
      r.start();
    } catch {
      clearTimeout(startReadyTimerRef.current);
      setStartingMic(false);
      setListening(false);
    }
  }

  function changeLang(v: string) {
    const next: AssistantLang = v === "te-IN" || v === "hi-IN" ? v : "en-IN";
    stopRecognition();
    stopSpeaking();
    setLang(next);
    if (typeof window !== "undefined") {
      safeLocalSet(LANG_STORAGE_KEY, next);
    }
  }

  async function send(q = text) {
    const trimmed = q.trim();
    if (!trimmed || busy) return;
    setText("");
    setBusy(true);
    const lastHelper = [...msgs].reverse().find((m) => m.from === "helper");
    const pendingLink =
      lastHelper?.reply?.link && !lastHelper.reply.autoNavigate && !lastHelper.skipPendingNav
        ? lastHelper.reply.link
        : null;
    const pendingLinkLabel = pendingLink ? (lastHelper?.reply?.linkLabel ?? null) : null;
    const history = msgs.slice(-6).map((m) => ({ from: m.from, text: m.text.slice(0, 500) }));

    setMsgs((m) => [...m, { from: "you", text: trimmed }]);
    try {
      const reply = await askAssistant({
        data: {
          question: trimmed,
          lang,
          portalMode: isTenantView ? "tenant" : "owner",
          inSocietyContext: Boolean(slug),
          societySlug: slug,
          history,
          pendingLink,
          pendingLinkLabel,
        },
      });
      setMsgs((m) => [...m, { from: "helper", text: reply.answer, reply }]);
      void speak(reply.answer, lang);
      if (reply.autoNavigate && reply.link) {
        const dest = resolveAssistantDestination(reply.link, slug);
        setTimeout(() => {
          void navigate({ to: dest as never });
          setOpen(false);
        }, 450);
      }
    } catch {
      const t = UI_COPY[lang].genericError;
      setMsgs((m) => [...m, { from: "helper", text: t }]);
      void speak(t, lang);
    } finally {
      setBusy(false);
    }
  }

  async function submitComplaint(i: number) {
    const c = msgs[i]?.reply?.complaint;
    if (!c) return;
    setBusy(true);
    try {
      const user = await getFirebaseUser();
      const { societyId } = user ? await fetchUserRole(user.uid) : { societyId: null };
      const db = getFirebaseFirestore();
      let effectiveSocietyId = societyId;
      if (!effectiveSocietyId && c.flatId) {
        const flatSnap = await getDoc(doc(db, "flats", c.flatId)).catch(() => null);
        const flatSoc = flatSnap?.data()?.["society_id"];
        if (typeof flatSoc === "string" && flatSoc.trim()) effectiveSocietyId = flatSoc.trim();
      }
      const now = new Date().toISOString();
      const ref = await addDoc(collection(db, "complaints"), {
        ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
        flat_id: c.flatId,
        owner_id: user?.uid ?? null,
        title: c.title,
        description: c.description,
        category: c.category,
        priority: "Normal",
        status: "Submitted",
        submitted_at: now,
        updated_at: now,
      });
      await addDoc(collection(db, "complaint_events"), {
        ...(effectiveSocietyId ? { society_id: effectiveSocietyId } : {}),
        complaint_id: ref.id,
        event: "submitted",
        actor_id: user?.uid ?? "",
        occurred_at: now,
        comment: null,
      });
      triggerPush({
        eventType: "complaint_updated",
        eventId: ref.id,
        societyId: effectiveSocietyId ?? null,
        title: "New complaint",
        body: c.title,
      });
      const submittedMsg = UI_COPY[lang].complaintSubmitted;
      setMsgs((m) =>
        m
          .map((x, j) => (j === i ? { ...x, reply: { ...x.reply!, complaint: null } } : x))
          .concat({
            from: "helper",
            text: submittedMsg,
            skipPendingNav: true,
            reply: { answer: submittedMsg, link: "/complaints", linkLabel: "Complaints", complaint: null },
          }),
      );
      void speak(submittedMsg, lang);
      window.dispatchEvent(new Event("complaints-changed"));
    } catch (e) {
      setMsgs((m) =>
        m.concat({
          from: "helper",
          text: `Could not submit: ${e instanceof Error ? e.message : "Please try again."}`,
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveExpense(i: number) {
    const ex = msgs[i]?.reply?.expense;
    if (!ex) return;
    setBusy(true);
    try {
      const user = await getFirebaseUser();
      if (!user) throw new Error("Please sign in again.");
      const db = getFirebaseFirestore();
      const { societyId } = await fetchUserRole(user.uid);
      let effectiveSocietyId = societyId;
      if (!effectiveSocietyId && slug) {
        const socSnap = await getDocs(query(collection(db, "societies"), where("slug", "==", slug))).catch(() => null);
        const matchedId = socSnap?.docs[0]?.id;
        if (matchedId) effectiveSocietyId = matchedId;
      }
      effectiveSocietyId = effectiveSocietyId || "s1";
      const now = new Date().toISOString();
      await addDoc(collection(db, "personal_expenses"), {
        user_id: user.uid,
        society_id: effectiveSocietyId,
        expense_date: ex.expenseDate,
        expense_month: ex.expenseDate.slice(0, 7),
        category: ex.category,
        amount: ex.amount,
        method: ex.method,
        note: ex.note.trim() || null,
        is_recurring: ex.isRecurring,
        created_at: now,
      });
      const savedMsg = UI_COPY[lang].expenseSaved;
      setMsgs((m) =>
        m
          .map((x, j) => (j === i ? { ...x, reply: { ...x.reply!, expense: null } } : x))
          .concat({
            from: "helper",
            text: savedMsg,
            skipPendingNav: true,
            reply: {
              answer: savedMsg,
              link: "/daily-expenses",
              linkLabel: "My Daily Expenses",
              complaint: null,
              expense: null,
            },
          }),
      );
      void speak(savedMsg, lang);
      window.dispatchEvent(new CustomEvent("personal-expenses-changed", { detail: { month: ex.expenseDate.slice(0, 7) } }));
    } catch (e) {
      setMsgs((m) =>
        m.concat({
          from: "helper",
          text: `Could not save expense: ${e instanceof Error ? e.message : "Please try again."}`,
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  const copy = UI_COPY[lang];

  useEffect(() => {
    if (!societyId || !userId) {
      setUnreadChatCount(0);
      return;
    }
    const db = getFirebaseFirestore();
    let latestRows: Array<{ sender_uid: string; created_at: string }> = [];
    const recomputeUnread = () => {
      if (cleanPathname === "/chat") {
        setUnreadChatCount(0);
        return;
      }
      const lastSeen = getSocietyChatSeenAt(societyId, userId);
      const count = latestRows.filter(
        (m) => m.sender_uid !== userId && (!lastSeen || m.created_at > lastSeen),
      ).length;
      setUnreadChatCount(count);
    };

    const q = query(
      collection(db, "societies", societyId, "chat_rooms", "general", "messages"),
      orderBy("created_at", "desc"),
      limit(9),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        latestRows = snap.docs.map((d) => ({
          sender_uid: String(d.data()["sender_uid"] ?? ""),
          created_at: String(d.data()["created_at"] ?? ""),
        }));
        recomputeUnread();
      },
      () => {
        setUnreadChatCount(0);
      },
    );
    const onSeen = () => recomputeUnread();
    window.addEventListener("chat-seen-changed", onSeen);
    return () => {
      unsub();
      window.removeEventListener("chat-seen-changed", onSeen);
    };
  }, [societyId, userId, cleanPathname]);

  useEffect(() => {
    const onOpenChat = () => {
      if (!societyId) return;
      if (userId) markSocietyChatSeen(societyId, userId);
      setLauncherMenuOpen(false);
      stopSpeaking();
      setOverlay("chat");
    };
    const onOpenNaina = () => {
      setLauncherMenuOpen(false);
      unlockAudio();
      setOverlay("naina");
    };
    window.addEventListener("open-sadan-chat", onOpenChat);
    window.addEventListener("open-naina-drawer", onOpenNaina);
    return () => {
      window.removeEventListener("open-sadan-chat", onOpenChat);
      window.removeEventListener("open-naina-drawer", onOpenNaina);
    };
  }, [societyId, userId]);

  useEffect(() => {
    if (!launcherMenuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (launcherBoxRef.current && !launcherBoxRef.current.contains(ev.target as Node)) {
        setLauncherMenuOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setLauncherMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [launcherMenuOpen]);

  if (overlay === "chat" && societyId) {
    return (
      <div className="fixed bottom-20 right-3 z-40 flex h-[min(590px,78vh)] w-[min(400px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl md:bottom-4 md:right-4 md:h-[min(600px,82vh)]">
        <SadanChatPanel
          mode="drawer"
          onClose={() => setOverlay("none")}
          onSwitchToNaina={() => {
            unlockAudio();
            setOverlay("naina");
          }}
          onExpandFull={() => {
            setOverlay("none");
            void navigate({ to: societyPath("/chat", slug) as never });
          }}
        />
      </div>
    );
  }

  if (!open) {
    const canOpenChat = Boolean(societyId) && cleanPathname !== "/chat";
    if (cleanPathname === "/chat") return null;
    return (
      <div
        ref={launcherBoxRef}
        className="fixed bottom-20 right-4 z-40 flex flex-col items-end gap-2.5 md:bottom-5 md:right-5"
      >
        {launcherMenuOpen && canOpenChat ? (
          <div className="flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() => {
                setLauncherMenuOpen(false);
                if (societyId && userId) markSocietyChatSeen(societyId, userId);
                setOverlay("chat");
              }}
              className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-teal-200 bg-[#ecfeff] px-4 py-2.5 text-sm font-extrabold text-[#13234a] shadow-lg transition hover:bg-teal-50"
            >
              <MessageCircle className="size-4 text-teal-700" />
              <span>SADANCHAT</span>
              {unreadChatCount > 0 ? (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-extrabold text-[#13234a]">
                  {unreadChatCount > 9 ? "9+" : unreadChatCount}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                setLauncherMenuOpen(false);
                unlockAudio();
                setOpen(true);
              }}
              className="flex min-h-11 items-center gap-2 rounded-2xl border border-sky-200 bg-white px-3.5 py-2 text-sm font-extrabold text-[#13234a] shadow-lg transition hover:bg-sky-50"
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-[#13234a] ring-1 ring-[#38bdf8]/60">
                <NainaAgentIcon className="size-4" />
              </span>
              <span>Naina</span>
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className="relative flex size-14 items-center justify-center rounded-full focus:outline-none"
          aria-label={canOpenChat ? "Open SADANCHAT or Naina" : "Open Naina"}
          aria-expanded={launcherMenuOpen}
          title={canOpenChat ? "SADANCHAT & Naina" : "Naina"}
          onClick={() => {
            if (!canOpenChat) {
              unlockAudio();
              setOpen(true);
              return;
            }
            setLauncherMenuOpen((prev) => !prev);
          }}
        >
          <span className="animate-sadan-orb-ring pointer-events-none absolute inset-0 rounded-full bg-teal-400/50" />
          <span className="relative flex size-14 items-center justify-center rounded-full bg-gradient-to-br from-[#0f766e] to-[#13234a] text-white shadow-xl ring-2 ring-white transition hover:brightness-110">
            <SadanChatNainaOrbIcon className="size-10" />
            {unreadChatCount > 0 && canOpenChat ? (
              <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 py-0.5 text-[11px] font-extrabold leading-none text-[#13234a] ring-2 ring-white">
                {unreadChatCount > 9 ? "9+" : unreadChatCount}
              </span>
            ) : null}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-20 right-4 z-40 flex h-[min(580px,78vh)] w-[min(390px,calc(100vw-2rem))] flex-col rounded-xl border border-border bg-card shadow-2xl md:bottom-4 md:h-[min(580px,82vh)]">
      <div className="flex items-center justify-between border-b border-border p-3">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-full bg-[#13234a] ring-1 ring-[#38bdf8]/50">
            <NainaAgentIcon className="size-5" />
          </span>
          <p className="font-semibold">Naina</p>
        </div>
        <div className="flex items-center gap-1.5">
          {societyId && cleanPathname !== "/chat" ? (
            <button
              type="button"
              onClick={() => {
                stopSpeaking();
                if (userId) markSocietyChatSeen(societyId, userId);
                setOverlay("chat");
              }}
              className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-extrabold text-teal-800 ring-1 ring-teal-200 hover:bg-teal-100"
            >
              <MessageCircle className="size-3" />
              <span>SADANCHAT</span>
            </button>
          ) : null}
          <select
            aria-label="Voice language"
            className="rounded-md border border-input bg-card px-2 py-1 text-xs"
            value={lang}
            onChange={(e) => changeLang(e.target.value)}
          >
            {languages.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="icon"
            aria-label={voiceOn ? "Mute voice replies" : "Turn on voice replies"}
            onClick={() => {
              const nextVoice = !voiceOn;
              if (!nextVoice) stopSpeaking();
              else unlockAudio();
              setVoiceOn(nextVoice);
              if (typeof window !== "undefined") {
                safeLocalSet(VOICE_STORAGE_KEY, String(nextVoice));
              }
            }}
          >
            {voiceOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close Naina"
            onClick={() => {
              stopSpeaking();
              setOpen(false);
            }}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {msgs.map((m, i) => (
          <div
            key={i}
            className={
              m.from === "you"
                ? "ml-8 rounded-lg border border-sidebar-border bg-sidebar-accent p-2.5 text-sidebar-accent-foreground"
                : "mr-8 rounded-lg bg-muted p-2.5"
            }
          >
            {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
            {m.reply?.link && (
              <Button asChild size="sm" className="mt-2">
                <Link to={resolveAssistantDestination(m.reply.link, slug) as never} onClick={() => setOpen(false)}>
                  {copy.openLabel(m.reply.linkLabel ?? "page")}
                </Link>
              </Button>
            )}
            {m.reply?.complaint && (
              <div className="mt-2 rounded-md border border-border bg-card p-2">
                <p className="font-medium">{m.reply.complaint.title}</p>
                <p className="text-xs text-muted-foreground">{m.reply.complaint.category}</p>
                <p className="mt-1 text-xs">{m.reply.complaint.description}</p>
                <Button size="sm" className="mt-2" disabled={busy} onClick={() => submitComplaint(i)}>
                  {copy.submitComplaint}
                </Button>
              </div>
            )}
            {m.reply?.expense && (
              <div className="mt-2 rounded-md border border-border bg-card p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">₹{m.reply.expense.amount.toLocaleString("en-IN")}</p>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">
                    {m.reply.expense.category}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {m.reply.expense.note} · {m.reply.expense.expenseDate} · {m.reply.expense.method.toUpperCase()}
                  {m.reply.expense.isRecurring ? " · Monthly" : ""}
                </p>
                <Button size="sm" className="mt-2" disabled={busy} onClick={() => saveExpense(i)}>
                  {copy.saveExpense}
                </Button>
              </div>
            )}
          </div>
        ))}

        {msgs.length === 1 && !busy && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(isTenantView
              ? copy.chips.tenant
              : role === "admin"
                ? copy.chips.admin
                : role === "resident"
                  ? copy.chips.resident
                  : copy.chips.committee
            ).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  unlockAudio();
                  void send(chip);
                }}
                className="rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:bg-muted"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {busy && <p className="text-xs text-muted-foreground">{copy.thinking}</p>}
        <div ref={scrollEndRef} />
      </div>

      <form
        className="flex gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          unlockAudio();
          void send();
        }}
      >
        <Button
          type="button"
          variant={listening ? "destructive" : startingMic ? "secondary" : "outline"}
          size="icon"
          disabled={transcribing}
          aria-label={listening ? "Stop listening" : startingMic ? "Starting mic" : "Speak"}
          onClick={() => listen()}
        >
          {listening ? <MicOff className="size-4" /> : <Mic className={`size-4 ${startingMic ? "animate-pulse text-amber-600" : ""}`} />}
        </Button>
        <input
          className="min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-sm"
          placeholder={
            transcribing
              ? copy.transcribing
              : startingMic
                ? copy.startingMic
                : recordingAudio
                  ? copy.recordingHint
                  : listening
                    ? copy.listening
                    : copy.placeholder
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
        />
        <Button type="submit" size="icon" aria-label="Send" disabled={busy || !text.trim()}>
          <Send className="size-4" />
        </Button>
      </form>
    </div>
  );
}
