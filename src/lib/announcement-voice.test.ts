import { describe, expect, it } from "vitest";
import {
  announcementVoiceStoragePath,
  concatFloat32Chunks,
  downsampleFloat32,
  encodeMonoWav,
  formatVoiceDuration,
  MAX_VOICE_BYTES,
  validateVoiceFile,
} from "./announcement-voice";

describe("announcement voice helpers", () => {
  it("formats durations cleanly as m:ss", () => {
    expect(formatVoiceDuration(null)).toBe("0:00");
    expect(formatVoiceDuration(undefined)).toBe("0:00");
    expect(formatVoiceDuration(-5)).toBe("0:00");
    expect(formatVoiceDuration(0)).toBe("0:00");
    expect(formatVoiceDuration(7)).toBe("0:07");
    expect(formatVoiceDuration(65)).toBe("1:05");
  });

  it("validates audio MIME/extensions and 5 MB limit", () => {
    expect(validateVoiceFile({ name: "notice.mp3", type: "audio/mpeg", size: 120_000 })).toBeNull();
    expect(validateVoiceFile({ name: "voice.m4a", type: "", size: 40_000 })).toBeNull();
    expect(validateVoiceFile({ name: "empty.wav", type: "audio/wav", size: 0 })).toMatch(/empty/i);
    expect(
      validateVoiceFile({ name: "big.wav", type: "audio/wav", size: MAX_VOICE_BYTES + 1 }),
    ).toMatch(/5 MB/i);
    expect(validateVoiceFile({ name: "photo.jpg", type: "image/jpeg", size: 50_000 })).toMatch(
      /valid audio file/i,
    );
  });

  it("builds society-scoped Firebase Storage paths", () => {
    expect(announcementVoiceStoragePath("s3", "abc-123", "WAV")).toBe(
      "societies/s3/announcements/abc-123.wav",
    );
    expect(announcementVoiceStoragePath(null, "abc-123", "m4a")).toBe(
      "societies/s1/announcements/abc-123.m4a",
    );
  });

  it("downsamples and encodes valid 16-bit mono RIFF WAV headers", async () => {
    const resampled = downsampleFloat32(
      concatFloat32Chunks([new Float32Array([0, 0.5, 1, 0.5]), new Float32Array([0, -0.5, -1, -0.5])]),
      32000,
      16000,
    );
    expect(resampled.length).toBe(4);

    const wav = encodeMonoWav(new Float32Array([0, 1.5, -1.5, 0.25]), 16000);
    expect(wav.type).toBe("audio/wav");
    expect(wav.size).toBe(44 + 4 * 2);

    const view = new DataView(await wav.arrayBuffer());
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3),
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11),
    );
    expect(riff).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
  });
});
