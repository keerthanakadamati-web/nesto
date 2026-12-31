import { useEffect, useId, useRef, useState } from "react";
import { Mic, MicOff, Pause, Play, Square, Trash2, Volume2 } from "lucide-react";

import {
  formatVoiceDuration,
  loadAnnouncementVoiceUrl,
  startUniversalVoiceCapture,
  type UniversalVoiceRecorder,
} from "@/lib/announcement-voice";
import {
  DICTATION_LANGUAGES,
  isSpeechRecognitionSupported,
  startSpeechDictation,
  type DictationLang,
  type DictationSession,
} from "@/lib/speech-to-text";

const VOICE_PLAY_EVENT = "sadan-shared-voice-play";

export type CapturedVoiceClip = {
  blob: Blob;
  ext: string;
  durationSec: number;
  previewUrl: string;
  transcript: string;
};

/**
 * Compact Speak-to-Type button with EN / TE / HI language selector for elders & quick typing.
 */
export function SpeakToTypeControl({
  onAppendText,
  lang,
  onLangChange,
  disabled = false,
  compact = false,
  className = "",
}: {
  onAppendText: (spokenChunk: string) => void;
  lang: DictationLang;
  onLangChange: (lang: DictationLang) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const [supported] = useState(() => isSpeechRecognitionSupported());
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const sessionRef = useRef<DictationSession | null>(null);
  const lastCommittedRef = useRef("");

  useEffect(() => {
    return () => {
      sessionRef.current?.stop();
    };
  }, []);

  if (!supported) return null;

  function toggleListening() {
    if (listening) {
      sessionRef.current?.stop();
      sessionRef.current = null;
      setListening(false);
      setInterim("");
      return;
    }
    lastCommittedRef.current = "";
    const session = startSpeechDictation({
      lang,
      onTranscript: (finalText, interimText) => {
        if (finalText && finalText.length > lastCommittedRef.current.length) {
          const delta = finalText.slice(lastCommittedRef.current.length).trim();
          lastCommittedRef.current = finalText;
          if (delta) onAppendText(delta);
        }
        setInterim(interimText);
      },
      onEnd: () => {
        setListening(false);
        setInterim("");
        sessionRef.current = null;
      },
      onError: () => {
        setListening(false);
        setInterim("");
        sessionRef.current = null;
      },
    });
    if (session) {
      sessionRef.current = session;
      setListening(true);
    }
  }

  if (compact) {
    const currentIdx = Math.max(
      0,
      DICTATION_LANGUAGES.findIndex((item) => item.code === lang),
    );
    const currentLang = DICTATION_LANGUAGES[currentIdx] ?? DICTATION_LANGUAGES[0]!;
    const cycleLang = () => {
      const next = DICTATION_LANGUAGES[(currentIdx + 1) % DICTATION_LANGUAGES.length] ?? DICTATION_LANGUAGES[0]!;
      onLangChange(next.code);
    };
    return (
      <div className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
        <button
          type="button"
          disabled={disabled || listening}
          onClick={cycleLang}
          title={`Switch speech language (${currentLang.label})`}
          className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-[#13234a] transition hover:bg-slate-200 disabled:opacity-50"
        >
          {currentLang.shortLabel}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={toggleListening}
          aria-label={listening ? "Stop speaking" : "Speak to type"}
          title={listening ? "Stop speaking" : `Speak to type (${currentLang.label})`}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition ${
            listening
              ? "animate-pulse bg-red-600 text-white"
              : "bg-sky-50 text-[#13234a] ring-1 ring-sky-200 hover:bg-sky-100"
          }`}
        >
          {listening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          <span className="hidden sm:inline">{listening ? "Stop" : "Speak"}</span>
        </button>
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
        {DICTATION_LANGUAGES.map((item) => (
          <button
            key={item.code}
            type="button"
            disabled={disabled || listening}
            onClick={() => onLangChange(item.code)}
            className={`rounded-md px-2 py-1 transition ${
              lang === item.code
                ? "bg-[#13234a] text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
            title={item.label}
          >
            {item.shortLabel}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={toggleListening}
        className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
          listening
            ? "animate-pulse border-red-300 bg-red-600 text-white"
            : "border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
        }`}
      >
        {listening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
        {listening ? "Stop speaking" : "Speak to type"}
      </button>
      {listening && interim ? (
        <span className="text-xs italic text-slate-500">"{interim}…"</span>
      ) : null}
    </div>
  );
}

export function useVoiceClipRecorder({
  maxDurationSec = 60,
  targetSampleRate = 8000,
  maxBytes = 2 * 1024 * 1024,
  lang = "en-IN",
  clip,
  onChangeClip,
}: {
  maxDurationSec?: number;
  targetSampleRate?: number;
  maxBytes?: number;
  lang?: DictationLang;
  clip: CapturedVoiceClip | null;
  onChangeClip: (clip: CapturedVoiceClip | null) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<UniversalVoiceRecorder | null>(null);
  const dictationRef = useRef<DictationSession | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const stopRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
      dictationRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function stopRecording() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    const recorder = recorderRef.current;
    recorderRef.current = null;
    const dictation = dictationRef.current;
    dictationRef.current = null;
    dictation?.stop();
    const transcript = dictation?.getText() ?? "";

    const captured = recorder ? await recorder.stop(elapsed).catch(() => null) : null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecording(false);

    if (!captured || captured.blob.size === 0) {
      setError("Could not capture audio. Please check microphone permission.");
      return;
    }
    if (captured.blob.size > maxBytes) {
      setError("Voice recording is too large. Please keep it shorter.");
      return;
    }
    if (clip?.previewUrl) URL.revokeObjectURL(clip.previewUrl);
    const previewUrl = URL.createObjectURL(captured.blob);
    onChangeClip({
      blob: captured.blob,
      ext: captured.ext,
      durationSec: captured.durationSec,
      previewUrl,
      transcript,
    });
  }

  stopRef.current = stopRecording;

  async function startRecording() {
    setError("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Microphone recording is not supported on this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = startUniversalVoiceCapture(stream, { targetSampleRate, maxBytes });
      recorderRef.current = recorder;
      dictationRef.current = startSpeechDictation({ lang });
      startedAtRef.current = Date.now();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        const next = Math.round((Date.now() - startedAtRef.current) / 1000);
        setSeconds(next);
        if (next >= maxDurationSec) {
          void stopRef.current();
        }
      }, 400);
    } catch {
      setError("Microphone permission was denied. Allow microphone access and try again.");
    }
  }

  function clearClip() {
    if (clip?.previewUrl) URL.revokeObjectURL(clip.previewUrl);
    onChangeClip(null);
  }

  return { recording, seconds, error, startRecording, stopRecording, clearClip };
}

export function VoiceClipPreviewCard({
  clip,
  onRemove,
}: {
  clip: CapturedVoiceClip;
  onRemove: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#13234a]">
          Voice note ready ({formatVoiceDuration(clip.durationSec)})
        </span>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
        >
          <Trash2 className="size-3.5" />
          Remove
        </button>
      </div>
      <audio controls src={clip.previewUrl} className="mt-1.5 h-8 w-full" />
      {clip.transcript ? (
        <p className="mt-1 text-xs text-slate-600">
          <span className="font-semibold">Text transcript:</span> {clip.transcript}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Reusable 1-tap voice recorder with live duration cap, optional auto-transcript capture, and preview.
 */
export function VoiceRecorderBox({
  maxDurationSec = 60,
  targetSampleRate = 8000,
  maxBytes = 2 * 1024 * 1024,
  lang = "en-IN",
  clip,
  onChangeClip,
  label = "Record voice note",
  hint,
}: {
  maxDurationSec?: number;
  targetSampleRate?: number;
  maxBytes?: number;
  lang?: DictationLang;
  clip: CapturedVoiceClip | null;
  onChangeClip: (clip: CapturedVoiceClip | null) => void;
  label?: string;
  hint?: string;
}) {
  const { recording, seconds, error, startRecording, stopRecording, clearClip } = useVoiceClipRecorder({
    maxDurationSec,
    targetSampleRate,
    maxBytes,
    lang,
    clip,
    onChangeClip,
  });

  return (
    <div className="space-y-2">
      {!clip ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={recording ? () => void stopRecording() : () => void startRecording()}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
              recording
                ? "animate-pulse bg-red-600 text-white hover:bg-red-700"
                : "border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10"
            }`}
          >
            {recording ? <Square className="size-4 fill-current" /> : <Mic className="size-4" />}
            {recording
              ? `Stop recording (${formatVoiceDuration(seconds)} / ${formatVoiceDuration(maxDurationSec)})`
              : label}
          </button>
          {hint && !recording ? <span className="text-xs text-slate-500">{hint}</span> : null}
        </div>
      ) : (
        <VoiceClipPreviewCard clip={clip} onRemove={clearClip} />
      )}
      {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
    </div>
  );
}

/**
 * Compact inline voice player with 1x/1.5x speed toggle, expired-audio placeholder, and permanent transcript.
 */
export function VoiceNoteBubble({
  audioPath,
  durationSec,
  expired = false,
  transcript,
  retentionDays = 45,
}: {
  audioPath?: string | null;
  durationSec?: number | null;
  expired?: boolean;
  transcript?: string | null;
  retentionDays?: number;
}) {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.5>(1);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState<number>(durationSec && durationSec > 0 ? durationSec : 0);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (expired || !audioPath) {
      setUrl("");
      return;
    }
    let active = true;
    setLoadError(false);
    loadAnnouncementVoiceUrl(audioPath)
      .then((resolved) => {
        if (active) setUrl(resolved);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [audioPath, expired]);

  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
      }
    };
    window.addEventListener(VOICE_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(VOICE_PLAY_EVENT, onOtherPlay);
  }, [playerId]);

  function toggleSpeed() {
    const next: 1 | 1.5 = speed === 1 ? 1.5 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  async function togglePlay() {
    const el = audioRef.current;
    if (!el || !url) return;
    if (!el.paused) {
      el.pause();
      setPlaying(false);
      return;
    }
    window.dispatchEvent(new CustomEvent(VOICE_PLAY_EVENT, { detail: playerId }));
    el.playbackRate = speed;
    try {
      await el.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  }

  return (
    <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-slate-900">
      {expired || !audioPath ? (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Volume2 className="size-4 shrink-0 text-slate-400" />
          <span>
            Voice note ({formatVoiceDuration(durationSec)}) · Audio cleared after {retentionDays} days
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={!url || loadError}
            onClick={() => void togglePlay()}
            aria-label={playing ? "Pause voice note" : "Play voice note"}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#13234a] text-white disabled:opacity-40"
          >
            {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>{loadError ? "Audio unavailable" : playing ? "Playing voice note" : "Voice note"}</span>
              <span>
                {formatVoiceDuration(playing ? elapsed : 0)} / {formatVoiceDuration(total)}
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-[#13234a] transition-all"
                style={{
                  width: total > 0 ? `${Math.min(100, Math.round((elapsed / total) * 100))}%` : "0%",
                }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={toggleSpeed}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
          >
            {speed}x
          </button>
          {url ? (
            <audio
              ref={audioRef}
              src={url}
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setTotal(Math.round(d));
              }}
              onTimeUpdate={(e) => setElapsed(e.currentTarget.currentTime)}
              onEnded={() => {
                setPlaying(false);
                setElapsed(0);
              }}
              className="hidden"
            />
          ) : null}
        </div>
      )}
      {transcript ? (
        <p className="border-t border-slate-100 pt-1.5 text-xs text-slate-600">
          <span className="font-semibold text-slate-700">Transcript:</span> {transcript}
        </p>
      ) : null}
    </div>
  );
}
