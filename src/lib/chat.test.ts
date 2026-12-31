import { describe, expect, it } from "vitest";
import {
  buildExpiredAudioPatch,
  canAccessChatRoom,
  computeChatAudioExpiry,
  directChatRoomId,
  extractDirectFlatId,
  isComplaintIntentText,
  mapChatFlatDocs,
} from "./chat";
import { chatVoiceStoragePath, complaintVoiceStoragePath } from "./announcement-voice";

describe("society chat helpers and audio-only retention", () => {
  it("enforces chat room access across committee, owners, tenants, and flat direct rooms", () => {
    expect(canAccessChatRoom("general", { role: "resident", isTenantView: true, allowedFlatIds: ["f1"] })).toBe(true);
    expect(canAccessChatRoom("owners", { role: "resident", isTenantView: true, allowedFlatIds: ["f1"] })).toBe(false);
    expect(canAccessChatRoom("owners", { role: "resident", isTenantView: false, allowedFlatIds: ["f1"] })).toBe(true);
    expect(canAccessChatRoom("committee", { role: "resident", isTenantView: false, allowedFlatIds: ["f1"] })).toBe(false);
    expect(canAccessChatRoom("committee", { role: "secretary", isTenantView: false, allowedFlatIds: [] })).toBe(true);

    const f1Room = directChatRoomId("f1");
    expect(extractDirectFlatId(f1Room)).toBe("f1");
    expect(canAccessChatRoom(f1Room, { role: "resident", isTenantView: false, allowedFlatIds: ["f1"] })).toBe(true);
    expect(canAccessChatRoom(f1Room, { role: "resident", isTenantView: false, allowedFlatIds: ["f2"] })).toBe(false);
    expect(canAccessChatRoom(f1Room, { role: "president", isTenantView: false, allowedFlatIds: [] })).toBe(true);
  });

  it("detects repair/maintenance keywords in English, Telugu, and Hindi to redirect users to Complaints", () => {
    expect(isComplaintIntentText("Kitchen pipe is leaking badly")).toBe(true);
    expect(isComplaintIntentText("Lift not working on 3rd floor")).toBe(true);
    expect(isComplaintIntentText("లిఫ్ట్ పనిచేయడం లేదు")).toBe(true);
    expect(isComplaintIntentText("నీళ్ళు లీక్ అవుతున్నాయి")).toBe(true);
    expect(isComplaintIntentText("Good morning everyone")).toBe(false);
    expect(isComplaintIntentText("ok")).toBe(false);
  });

  it("computes 45-day audio expiry and expires only audio metadata while preserving text proof", () => {
    const sent = "2026-12-01T10:00:00.000Z";
    const expires = computeChatAudioExpiry(sent, 45);
    expect(expires).toBe("2027-01-15T10:00:00.000Z");

    const patch = buildExpiredAudioPatch();
    expect(patch).toEqual({ audio_expired: true, audio_path: null });
    expect("text" in patch).toBe(false);
    expect("transcript" in patch).toBe(false);
  });

  it("isolates chat-audio and complaint-audio under strict top-level Storage prefixes", () => {
    expect(chatVoiceStoragePath("s2", "general", "msg-1", "wav")).toBe("chat-audio/s2/general/msg-1.wav");
    expect(complaintVoiceStoragePath("s2", "cmp-1", "v-1", "wav")).toBe("complaint-audio/s2/cmp-1/v-1.wav");
  });

  it("extracts real flat numbers from Firestore doc snapshots without 'Flat Flat' duplication", () => {
    const mapped = mapChatFlatDocs([
      { id: "d2", data: () => ({ flat_number: "Flat 102", owner_name: "Ramesh" }) },
      { id: "d1", data: () => ({ flat_number: "101", owner_name: "Bhagya" }) },
      { id: "d3", data: () => ({ flatNumber: "201", tenant_name: "Suresh" }) },
      { id: "d1", data: () => ({ flat_number: "101" }) },
    ]);
    expect(mapped).toEqual([
      { id: "d1", flat_number: "101", resident_name: "Bhagya" },
      { id: "d2", flat_number: "102", resident_name: "Ramesh" },
      { id: "d3", flat_number: "201", resident_name: "Suresh" },
    ]);
  });
});
