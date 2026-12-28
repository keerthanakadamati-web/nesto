export const MAX_VOICE_DURATION_SEC = 90;
export const MAX_VOICE_BYTES = 5 * 1024 * 1024;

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
  const isAudioMime = file.type.startsWith("audio/") || file.type === "video/webm";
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

/** Chooses the best supported MediaRecorder MIME type for the current browser. */
export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "audio/mp4",
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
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
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("aac")) return "aac";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("webm")) return "webm";
  const match = fileName?.match(/\.([a-z0-9]+)$/i);
  return match?.[1]?.toLowerCase() || "m4a";
}

/**
 * Converts browser-specific `.webm`/`.ogg` recordings into universal 16 kHz mono WAV
 * so announcements recorded on Android or Desktop play reliably on iPhone Safari too.
 */
export async function normalizeRecordedAudio(
  blob: Blob,
  fallbackDurationSec: number,
): Promise<{ blob: Blob; ext: string; durationSec: number }> {
  const mime = (blob.type || "").toLowerCase();
  const isUniversal =
    mime.includes("mp4") ||
    mime.includes("mpeg") ||
    mime.includes("wav") ||
    mime.includes("aac");

  if (!isUniversal && typeof window !== "undefined") {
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
        const resampled = downsampleFloat32(mono, decoded.sampleRate, TARGET_WAV_SAMPLE_RATE);
        const wavBlob = encodeMonoWav(
          resampled,
          Math.min(decoded.sampleRate, TARGET_WAV_SAMPLE_RATE),
        );
        if (wavBlob.size <= MAX_VOICE_BYTES) {
          return {
            blob: wavBlob,
            ext: "wav",
            durationSec: Math.max(1, Math.round(decoded.duration || fallbackDurationSec)),
          };
        }
      } catch {
        // Fall back to original recorded blob cleanly if Web Audio decoding fails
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

export async function uploadAnnouncementVoice(
  societyId: string | null | undefined,
  blob: Blob,
  durationSec: number,
  fileName?: string,
): Promise<{ path: string; durationSec: number }> {
  if (blob.size > MAX_VOICE_BYTES) {
    throw new Error("Voice recording exceeds the 5 MB upload limit.");
  }
  const { getStorage, ref, uploadBytes } = await import("firebase/storage");
  const ext = extensionFromMimeOrName(blob.type || "", fileName);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = announcementVoiceStoragePath(societyId, id, ext);
  const contentType = blob.type || (ext === "wav" ? "audio/wav" : ext === "mp3" ? "audio/mpeg" : "audio/mp4");
  await uploadBytes(ref(getStorage(), path), blob, { contentType });
  return { path, durationSec: Math.max(1, Math.round(durationSec)) };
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
