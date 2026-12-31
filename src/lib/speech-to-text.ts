export type DictationLang = "en-IN" | "te-IN" | "hi-IN";

export const DICTATION_LANGUAGES: readonly {
  code: DictationLang;
  shortLabel: string;
  label: string;
}[] = [
  { code: "en-IN", shortLabel: "EN", label: "English" },
  { code: "te-IN", shortLabel: "తె", label: "Telugu" },
  { code: "hi-IN", shortLabel: "हि", label: "Hindi" },
];

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechCtor() !== null;
}

export type DictationSession = {
  stop: () => void;
  getText: () => string;
};

/**
 * Starts continuous browser SpeechRecognition in English, Telugu, or Hindi ($0 local/browser API).
 * Returns null cleanly when unsupported on the current device.
 */
export function startSpeechDictation(options: {
  lang: DictationLang;
  onTranscript?: (finalText: string, interimText: string) => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}): DictationSession | null {
  const Ctor = getSpeechCtor();
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = options.lang;
  rec.continuous = true;
  rec.interimResults = true;

  let accumulated = "";
  let stopped = false;

  rec.onresult = (ev) => {
    let finals = "";
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const text = r?.[0]?.transcript?.trim() ?? "";
      if (!text) continue;
      if (r.isFinal) {
        finals = finals ? `${finals} ${text}` : text;
      } else {
        interim = interim ? `${interim} ${text}` : text;
      }
    }
    if (finals) {
      accumulated = accumulated ? `${accumulated} ${finals}` : finals;
    }
    options.onTranscript?.(accumulated, interim);
  };

  rec.onerror = (ev) => {
    const code = ev?.error || "unknown";
    if (code !== "no-speech" && code !== "aborted") {
      options.onError?.(code);
    }
  };

  rec.onend = () => {
    if (!stopped) options.onEnd?.();
  };

  try {
    rec.start();
  } catch {
    return null;
  }

  return {
    getText: () => accumulated.trim(),
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        rec.stop();
      } catch {
        // ignore stop errors when already inactive
      }
    },
  };
}
