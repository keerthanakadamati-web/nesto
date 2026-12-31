export const MAX_VOICE_DURATION_SEC = 90;
export const MAX_VOICE_BYTES = 5 * 1024 * 1024;
export const CHAT_VOICE_SAMPLE_RATE = 8000;
export const CHAT_MAX_VOICE_DURATION_SEC = 60;
export const CHAT_MAX_VOICE_BYTES = 2 * 1024 * 1024;
export const CHAT_VOICE_RETENTION_DAYS = 45;
export const COMPLAINT_VOICE_SAMPLE_RATE = 8000;
export const COMPLAINT_MAX_VOICE_DURATION_SEC = 60;

const TARGET_WAV_SAMPLE_RATE = 16000;
const ALLOWED_AUDIO_EXT_RE = /\.(mp3|m4a|wav|aac|ogg|opus|webm|mp4)$/i;
const urlCache = new Map<string, string>();

/** Formats duration seconds cleanly as `m:ss`. */
export function formatVoiceDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/** Validates an uploaded audio file before storage upload. */
export function validateVoiceFile(file: Pick<File, "name" | "type" | "size">): string | null {
  if (file.size <= 0) return "Selected audio file is empty.";
  if (file.size > MAX_VOICE_BYTES) return "Voice file must be 5 MB or smaller.";
  const isAudioMime = file.type.startsWith("audio/") || file.type === "video/webm" || file.type === "video/mp4";
  const hasAudioExt = ALLOWED_AUDIO_EXT_RE.test(file.name);
  if (!isAudioMime && !hasAudioExt) {
    return "Please choose a valid audio file (MP3, M4A, WAV, AAC, OGG, or WEBM).";
  }
  return null;
}

/** Builds a society-scoped Storage path permitted by `societies/{societyId}/{allPaths=**}`. */
export function announcementVoiceStoragePath(
  societyId: string | null | undefined,
  fileId: string,
  ext: string,
): string {
  const safeSoc = (societyId ?? "").trim() || "s1";
  const cleanExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "wav";
  return `societies/${safeSoc}/announcements/${fileId}.${cleanExt}`;
}

export function chatVoiceStoragePath(
  societyId: string | null | undefined,
  roomId: string,
  msgId: string,
  ext: string,
): string {
  const safeSoc = (societyId ?? "").trim() || "s1";
  const safeRoom = roomId.replace(/[^a-z0-9_-]/gi, "_");
  const cleanExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "wav";
  return `chat-audio/${safeSoc}/${safeRoom}/${msgId}.${cleanExt}`;
}

export function complaintVoiceStoragePath(
  societyId: string | null | undefined,
  complaintId: string,
  fileId: string,
  ext: string,
): string {
  const safeSoc = (societyId ?? "").trim() || "s1";
  const safeComplaint = complaintId.replace(/[^a-z0-9_-]/gi, "_");
  const cleanExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "wav";
  return `complaint-audio/${safeSoc}/${safeComplaint}/${fileId}.${cleanExt}`;
}

/** Chooses a fallback MediaRecorder MIME type for browsers where live PCM capture isn't used. */
export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

/** Concatenates captured PCM Float32 chunks into a single contiguous array. */
export function concatFloat32Chunks(chunks: readonly Float32Array[]): Float32Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Linearly resamples mono audio PCM samples to a target sample rate. */
export function downsampleFloat32(
  input: Float32Array,
  fromRate: number,
  toRate: number = TARGET_WAV_SAMPLE_RATE,
): Float32Array {
  if (fromRate <= 0 || toRate <= 0 || fromRate <= toRate || input.length === 0) {
    return input;
  }
  const ratio = fromRate / toRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(input.length - 1, left + 1);
    const frac = pos - left;
    output[i] = input[left]! * (1 - frac) + input[right]! * frac;
  }
  return output;
}

/** Encodes mono float samples [-1, 1] into a standard 16-bit PCM WAV Blob. */
export function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function extensionFromMimeOrName(mimeType: string, fileName?: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("wav")) return "wav";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("aac")) return "aac";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("webm")) return "webm";
  const match = fileName?.match(/\.([a-z0-9]+)$/i);
  return match?.[1]?.toLowerCase() || "wav";
}

export type VoiceCaptureOptions = {
  targetSampleRate?: number;
  maxBytes?: number;
};

/**
 * Converts recorded audio (`webm`, `ogg`, or Chromium fragmented `mp4`) into standard
 * mono 16-bit PCM WAV so every phone (iPhone Safari + Android Chrome + Desktop) plays cleanly.
 */
export async function normalizeRecordedAudio(
  blob: Blob,
  fallbackDurationSec: number,
  alwaysConvertRecorded = false,
  options: VoiceCaptureOptions = {},
): Promise<{ blob: Blob; ext: string; durationSec: number }> {
  const targetRate = options.targetSampleRate ?? TARGET_WAV_SAMPLE_RATE;
  const maxBytes = options.maxBytes ?? MAX_VOICE_BYTES;
  const mime = (blob.type || "").toLowerCase();
  const skipConvert = !alwaysConvertRecorded && (mime.includes("wav") || mime.includes("mpeg") || mime.includes("mp3"));

  if (!skipConvert && typeof window !== "undefined") {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = new AudioCtx();
        const arrayBuf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        const mono = new Float32Array(decoded.length);
        const channels = Math.max(1, decoded.numberOfChannels);
        for (let c = 0; c < channels; c++) {
          const data = decoded.getChannelData(c);
          for (let i = 0; i < decoded.length; i++) {
            mono[i] = mono[i]! + data[i]! / channels;
          }
        }
        const resampled = downsampleFloat32(mono, decoded.sampleRate, targetRate);
        const wavBlob = encodeMonoWav(
          resampled,
          Math.min(decoded.sampleRate, targetRate),
        );
        if (wavBlob.size <= maxBytes) {
          return {
            blob: wavBlob,
            ext: "wav",
            durationSec: Math.max(1, Math.round(decoded.duration || fallbackDurationSec)),
          };
        }
      } catch {
        // Fall back to original blob cleanly if Web Audio decoding fails
      } finally {
        await ctx?.close().catch(() => {});
      }
    }
  }

  return {
    blob,
    ext: extensionFromMimeOrName(mime),
    durationSec: Math.max(1, Math.round(fallbackDurationSec)),
  };
}

export type UniversalVoiceRecorder = {
  stop: (fallbackDurationSec: number) => Promise<{ blob: Blob; ext: string; durationSec: number } | null>;
  cancel: () => void;
};

/**
 * Captures universal mono 16-bit PCM WAV directly via Web Audio API
 * (eliminating Chromium fMP4 / WebM incompatibility on iOS Safari), with MediaRecorder fallback.
 */
export function startUniversalVoiceCapture(
  stream: MediaStream,
  options: VoiceCaptureOptions = {},
): UniversalVoiceRecorder {
  const targetRate = options.targetSampleRate ?? TARGET_WAV_SAMPLE_RATE;
  const maxBytes = options.maxBytes ?? MAX_VOICE_BYTES;
  const AudioCtx =
    typeof window !== "undefined"
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let muteGain: GainNode | null = null;
  const pcmChunks: Float32Array[] = [];
  let capturedRate = targetRate;

  if (AudioCtx) {
    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      capturedRate = ctx.sampleRate || targetRate;
      source = ctx.createMediaStreamSource(stream);
      processor = ctx.createScriptProcessor(4096, 1, 1);
      muteGain = ctx.createGain();
      muteGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        if (input && input.length > 0) {
          pcmChunks.push(new Float32Array(input));
        }
      };

      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(ctx.destination);
    } catch {
      ctx = null;
    }
  }

  // Backup MediaRecorder in case Web Audio captured zero buffers on a restricted device
  let mediaRecorder: MediaRecorder | null = null;
  const mediaChunks: BlobPart[] = [];
  const mimeType = pickRecorderMimeType();
  if (typeof MediaRecorder !== "undefined") {
    try {
      mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) mediaChunks.push(ev.data);
      };
      mediaRecorder.start(250);
    } catch {
      mediaRecorder = null;
    }
  }

  const cleanupNodes = async () => {
    try {
      if (processor) processor.onaudioprocess = null;
      source?.disconnect();
      processor?.disconnect();
      muteGain?.disconnect();
    } catch {
      // ignore
    }
    if (ctx) {
      await ctx.close().catch(() => {});
      ctx = null;
    }
  };

  return {
    cancel() {
      if (mediaRecorder && mediaRecorder.state !== "inactive") {
        try {
          mediaRecorder.stop();
        } catch {
          // ignore
        }
      }
      void cleanupNodes();
    },
    async stop(fallbackDurationSec: number) {
      const stopRecorder = new Promise<Blob | null>((resolve) => {
        if (!mediaRecorder || mediaRecorder.state === "inactive") {
          resolve(
            mediaChunks.length > 0
              ? new Blob(mediaChunks, { type: mimeType || "audio/webm" })
              : null,
          );
          return;
        }
        const rec = mediaRecorder;
        rec.onstop = () => {
          resolve(
            mediaChunks.length > 0
              ? new Blob(mediaChunks, { type: rec.mimeType || mimeType || "audio/webm" })
              : null,
          );
        };
        try {
          rec.stop();
        } catch {
          resolve(null);
        }
      });

      const [, fallbackBlob] = await Promise.all([cleanupNodes(), stopRecorder]);

      if (pcmChunks.length > 0) {
        const merged = concatFloat32Chunks(pcmChunks);
        const hasSignal = merged.some((v) => Math.abs(v) > 0.0001);
        if (hasSignal && merged.length > 0) {
          const resampled = downsampleFloat32(merged, capturedRate, targetRate);
          const outRate = Math.min(capturedRate, targetRate);
          const wavBlob = encodeMonoWav(resampled, outRate);
          const actualDuration = Math.max(1, Math.round(merged.length / capturedRate || fallbackDurationSec));
          if (wavBlob.size <= maxBytes) {
            return { blob: wavBlob, ext: "wav", durationSec: actualDuration };
          }
        }
      }

      if (!fallbackBlob || fallbackBlob.size === 0) return null;
      return normalizeRecordedAudio(fallbackBlob, fallbackDurationSec, true, options);
    },
  };
}

export async function uploadVoiceAtPath(
  path: string,
  blob: Blob,
  durationSec: number,
  maxBytes: number = MAX_VOICE_BYTES,
  fileName?: string,
): Promise<{ path: string; durationSec: number }> {
  if (blob.size > maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`Voice recording exceeds the ${mb} MB upload limit.`);
  }
  const { getStorage, ref, uploadBytes } = await import("firebase/storage");
  const ext = extensionFromMimeOrName(blob.type || "", fileName);
  const contentType = blob.type || (ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : "audio/mp4");
  await uploadBytes(ref(getStorage(), path), blob, { contentType });
  return { path, durationSec: Math.max(1, Math.round(durationSec)) };
}

export async function uploadAnnouncementVoice(
  societyId: string | null | undefined,
  blob: Blob,
  durationSec: number,
  fileName?: string,
): Promise<{ path: string; durationSec: number }> {
  const ext = extensionFromMimeOrName(blob.type || "", fileName);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = announcementVoiceStoragePath(societyId, id, ext);
  return uploadVoiceAtPath(path, blob, durationSec, MAX_VOICE_BYTES, fileName);
}

export async function loadAnnouncementVoiceUrl(voicePath: string): Promise<string> {
  const cached = urlCache.get(voicePath);
  if (cached) return cached;
  const { getDownloadURL, getStorage, ref } = await import("firebase/storage");
  const url = await getDownloadURL(ref(getStorage(), voicePath));
  urlCache.set(voicePath, url);
  return url;
}

export async function deleteAnnouncementVoice(voicePath: string | null | undefined): Promise<void> {
  if (!voicePath || !voicePath.trim()) return;
  urlCache.delete(voicePath);
  try {
    const { deleteObject, getStorage, ref } = await import("firebase/storage");
    await deleteObject(ref(getStorage(), voicePath));
  } catch {
    // Ignore already-deleted or unreachable storage objects during cleanup
  }
}
