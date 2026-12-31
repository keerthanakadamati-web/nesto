import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import {
  CHAT_MAX_VOICE_BYTES,
  CHAT_VOICE_RETENTION_DAYS,
  chatVoiceStoragePath,
  uploadVoiceAtPath,
} from "@/lib/announcement-voice";
import { getSocietyEncryptionKeys } from "@/lib/crypto.functions";
import { decryptTextWithKey, encryptTextWithKey, isEncryptedPayload } from "@/lib/pii-crypto";
import { isCommittee, roleLabel, type Role } from "@/lib/permissions";
import { triggerPush } from "@/lib/push-client";
import { safeLocalGet, safeLocalSet } from "@/lib/safe-storage";

const CHAT_SEEN_PREFIX = "sadan:chat-seen:";

export function markSocietyChatSeen(societyId: string, userId: string): void {
  if (!societyId || !userId) return;
  safeLocalSet(`${CHAT_SEEN_PREFIX}${societyId}:${userId}`, new Date().toISOString());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("chat-seen-changed"));
  }
}

export function getSocietyChatSeenAt(societyId: string, userId: string): string {
  if (!societyId || !userId) return "";
  return safeLocalGet(`${CHAT_SEEN_PREFIX}${societyId}:${userId}`) ?? "";
}

export type ChatRoomKind = "general" | "owners" | "committee" | "direct";

export type ChatMessage = {
  id: string;
  society_id: string;
  room_id: string;
  sender_uid: string;
  sender_name: string;
  sender_role: Role;
  sender_flat_number: string | null;
  text: string;
  transcript: string | null;
  audio_path: string | null;
  audio_duration_sec: number | null;
  audio_expires_at: string | null;
  audio_expired: boolean;
  reply_to_id: string | null;
  reply_to_sender: string | null;
  reply_to_preview: string | null;
  pinned: boolean;
  reactions: Record<string, string[]>;
  created_at: string;
};

export type ChatViewerContext = {
  role: Role;
  isTenantView: boolean;
  allowedFlatIds: readonly string[];
};

export const CHAT_QUICK_REPLIES = [
  "Ok 👍",
  "Thank you 🙏",
  "Noted ✅",
  "Please call me",
  "Checking now",
] as const;

export const CHAT_REACTIONS = ["👍", "🙏", "✅", "❤️"] as const;

const COMPLAINT_INTENT_RE =
  /\b(leak|leaking|leakage|pipe|tap|water issue|no water|seepage|drain|clog|blocked|lift|elevator|power cut|electricity|current|switch|light out|garbage|cleaning|sweep|mosquito|cctv|gate broken|repair|broken|not working|complaint|plumber|electrician)\b|(లీక్|నీళ్ళు|పైపు|లిఫ్ట్|కరెంట్|సమస్య|कंप्लेंट|लीक|पानी|लिफ्ट|बिजली|खराब|शिकायत)/i;

/** Detects when someone is describing a maintenance repair in Chat so we can nudge them to Complaints. */
export function isComplaintIntentText(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 4) return false;
  return COMPLAINT_INTENT_RE.test(clean);
}

/** Formats the room ID for direct Flat <-> Committee chats cleanly. */
export function directChatRoomId(flatId: string): string {
  return `direct_${flatId.trim()}`;
}

export function isDirectChatRoom(roomId: string): boolean {
  return roomId.startsWith("direct_") && roomId.length > 7;
}

export function extractDirectFlatId(roomId: string): string | null {
  return isDirectChatRoom(roomId) ? roomId.slice("direct_".length) : null;
}

export type ChatFlatOption = {
  id: string;
  flat_number: string;
  resident_name?: string;
};

type FlatDocRecord = {
  id: string;
  data: (() => Record<string, unknown>) | Record<string, unknown>;
};

/**
 * Extracts normalized flat options from Firestore docs (`d.data()` method or plain object),
 * stripping duplicate leading "Flat " labels and sorting numerically.
 */
export function mapChatFlatDocs(docs: readonly FlatDocRecord[]): ChatFlatOption[] {
  const seen = new Set<string>();
  const out: ChatFlatOption[] = [];
  for (const d of docs) {
    if (!d?.id || seen.has(d.id)) continue;
    seen.add(d.id);
    const row = typeof d.data === "function" ? d.data() : d.data;
    const rawNum = String(row?.["flat_number"] ?? row?.["flatNumber"] ?? "")
      .trim()
      .replace(/^flat\s+/i, "");
    const resident =
      typeof row?.["owner_name"] === "string" && row["owner_name"].trim()
        ? row["owner_name"].trim()
        : typeof row?.["tenant_name"] === "string" && row["tenant_name"].trim()
          ? row["tenant_name"].trim()
          : "";
    out.push({
      id: d.id,
      flat_number: rawNum || d.id,
      ...(resident ? { resident_name: resident } : {}),
    });
  }
  return out.sort((a, b) => a.flat_number.localeCompare(b.flat_number, undefined, { numeric: true }));
}

/** Enforces room membership rules matching SadanCloud's role and Tenant Mode boundaries. */
export function canAccessChatRoom(roomId: string, viewer: ChatViewerContext): boolean {
  if (!viewer.role) return false;
  if (roomId === "committee") return isCommittee(viewer.role);
  if (roomId === "owners") return isCommittee(viewer.role) || !viewer.isTenantView;
  if (roomId === "general") return true;
  const flatId = extractDirectFlatId(roomId);
  if (flatId) {
    return isCommittee(viewer.role) || viewer.allowedFlatIds.includes(flatId);
  }
  return false;
}

/** Computes ISO timestamp N days after send for audio-only automatic deletion. */
export function computeChatAudioExpiry(
  sentAtIso: string,
  retentionDays: number = CHAT_VOICE_RETENTION_DAYS,
): string {
  const ms = Date.parse(sentAtIso);
  const base = Number.isFinite(ms) ? ms : Date.now();
  return new Date(base + retentionDays * 86_400_000).toISOString();
}

/** Produces the metadata-safe patch applied when deleting expired chat audio while keeping text proof. */
export function buildExpiredAudioPatch() {
  return {
    audio_expired: true,
    audio_path: null,
  } as const;
}

function mapChatMessage(id: string, data: Record<string, unknown>, fallbackSocietyId: string, fallbackRoomId: string): ChatMessage {
  const rawReactions = data["reactions"];
  const reactions: Record<string, string[]> = {};
  if (rawReactions && typeof rawReactions === "object" && !Array.isArray(rawReactions)) {
    for (const [emoji, list] of Object.entries(rawReactions as Record<string, unknown>)) {
      if (Array.isArray(list)) {
        reactions[emoji] = list.filter((x): x is string => typeof x === "string");
      }
    }
  }
  return {
    id,
    society_id: typeof data["society_id"] === "string" ? data["society_id"] : fallbackSocietyId,
    room_id: typeof data["room_id"] === "string" ? data["room_id"] : fallbackRoomId,
    sender_uid: String(data["sender_uid"] ?? ""),
    sender_name: String(data["sender_name"] ?? "Member"),
    sender_role: typeof data["sender_role"] === "string" ? (data["sender_role"] as Role) : "resident",
    sender_flat_number: typeof data["sender_flat_number"] === "string" ? data["sender_flat_number"] : null,
    text: String(data["text"] ?? ""),
    transcript: typeof data["transcript"] === "string" && data["transcript"].trim() ? data["transcript"] : null,
    audio_path: typeof data["audio_path"] === "string" && data["audio_path"].trim() ? data["audio_path"] : null,
    audio_duration_sec: typeof data["audio_duration_sec"] === "number" ? data["audio_duration_sec"] : null,
    audio_expires_at: typeof data["audio_expires_at"] === "string" ? data["audio_expires_at"] : null,
    audio_expired: Boolean(data["audio_expired"]),
    reply_to_id: typeof data["reply_to_id"] === "string" ? data["reply_to_id"] : null,
    reply_to_sender: typeof data["reply_to_sender"] === "string" ? data["reply_to_sender"] : null,
    reply_to_preview: typeof data["reply_to_preview"] === "string" ? data["reply_to_preview"] : null,
    pinned: Boolean(data["pinned"]),
    reactions,
    created_at: String(data["created_at"] ?? ""),
  };
}

export function subscribeChatMessages(opts: {
  societyId: string;
  roomId: string;
  limitCount: number;
  isCommitteeMember: boolean;
  onUpdate: (messages: ChatMessage[]) => void;
  onError?: (err: Error) => void;
}): Unsubscribe {
  const db = getFirebaseFirestore();
  const q = query(
    collection(db, "societies", opts.societyId, "chat_rooms", opts.roomId, "messages"),
    orderBy("created_at", "desc"),
    limit(opts.limitCount),
  );

  return onSnapshot(
    q,
    async (snap) => {
      const mapped = snap.docs
        .map((d) => mapChatMessage(d.id, d.data() as Record<string, unknown>, opts.societyId, opts.roomId))
        .reverse();

      const hasEncrypted = mapped.some(
        (m) => isEncryptedPayload(m.text) || (m.transcript ? isEncryptedPayload(m.transcript) : false),
      );
      if (hasEncrypted && opts.isCommitteeMember) {
        try {
          const { piiKey } = await getSocietyEncryptionKeys({ data: { societyId: opts.societyId } });
          if (piiKey) {
            for (const m of mapped) {
              if (isEncryptedPayload(m.text)) {
                m.text = await decryptTextWithKey(m.text, piiKey).catch(() => m.text);
              }
              if (m.transcript && isEncryptedPayload(m.transcript)) {
                m.transcript = await decryptTextWithKey(m.transcript, piiKey).catch(() => m.transcript);
              }
            }
          }
        } catch {
          // Leave ciphertext fallback if key endpoint fails
        }
      }

      opts.onUpdate(mapped);
    },
    (err) => {
      opts.onError?.(err);
    },
  );
}

export function subscribeChatRoomMeta(
  societyId: string,
  roomId: string,
  onUpdate: (meta: { locked_for_residents: boolean }) => void,
): Unsubscribe {
  const db = getFirebaseFirestore();
  return onSnapshot(
    doc(db, "societies", societyId, "chat_rooms", roomId),
    (snap) => {
      const data = snap.data() as Record<string, unknown> | undefined;
      onUpdate({ locked_for_residents: Boolean(data?.["locked_for_residents"]) });
    },
    () => {
      onUpdate({ locked_for_residents: false });
    },
  );
}

export async function setChatRoomLock(societyId: string, roomId: string, locked: boolean): Promise<void> {
  const db = getFirebaseFirestore();
  await setDoc(
    doc(db, "societies", societyId, "chat_rooms", roomId),
    { room_id: roomId, society_id: societyId, locked_for_residents: locked, updated_at: new Date().toISOString() },
    { merge: true },
  );
}

export async function sendChatMessage(input: {
  societyId: string;
  roomId: string;
  roomLabel: string;
  senderUid: string;
  senderName: string;
  senderRole: Role;
  senderFlatNumber: string | null;
  text: string;
  replyTo?: { id: string; senderName: string; preview: string } | null;
  voice?: { blob: Blob; ext: string; durationSec: number; transcript: string } | null;
}): Promise<string> {
  const cleanText = input.text.trim().slice(0, 2000);
  const cleanTranscript = (input.voice?.transcript ?? "").trim().slice(0, 2000);
  if (!cleanText && !input.voice) {
    throw new Error("Type a message, speak to type, or record a voice note.");
  }

  const msgId = crypto.randomUUID();
  const now = new Date().toISOString();
  const db = getFirebaseFirestore();

  let storedText = cleanText;
  let storedTranscript: string | null = cleanTranscript || null;

  if (input.roomId === "committee") {
    try {
      const { piiKey } = await getSocietyEncryptionKeys({ data: { societyId: input.societyId } });
      if (piiKey) {
        if (storedText) storedText = await encryptTextWithKey(storedText, piiKey);
        if (storedTranscript) storedTranscript = await encryptTextWithKey(storedTranscript, piiKey);
      }
    } catch {
      // Fall back safely if encryption key is unavailable
    }
  }

  let audio_path: string | null = null;
  let audio_duration_sec: number | null = null;
  let audio_expires_at: string | null = null;

  if (input.voice) {
    const path = chatVoiceStoragePath(input.societyId, input.roomId, msgId, input.voice.ext);
    const up = await uploadVoiceAtPath(path, input.voice.blob, input.voice.durationSec, CHAT_MAX_VOICE_BYTES);
    audio_path = up.path;
    audio_duration_sec = up.durationSec;
    audio_expires_at = computeChatAudioExpiry(now, CHAT_VOICE_RETENTION_DAYS);
  }

  const messagePath = `societies/${input.societyId}/chat_rooms/${input.roomId}/messages/${msgId}`;
  await setDoc(doc(db, messagePath), {
    society_id: input.societyId,
    room_id: input.roomId,
    sender_uid: input.senderUid,
    sender_name: input.senderName.trim() || roleLabel(input.senderRole) || "Member",
    sender_role: input.senderRole,
    sender_flat_number: input.senderFlatNumber,
    text: storedText,
    transcript: storedTranscript,
    audio_path,
    audio_duration_sec,
    audio_expires_at,
    audio_expired: false,
    reply_to_id: input.replyTo?.id ?? null,
    reply_to_sender: input.replyTo?.senderName ?? null,
    reply_to_preview: input.replyTo?.preview ? input.replyTo.preview.slice(0, 120) : null,
    pinned: false,
    reactions: {},
    created_at: now,
  });

  if (audio_path && audio_expires_at) {
    await setDoc(doc(db, "chat_audio_index", msgId), {
      society_id: input.societyId,
      room_id: input.roomId,
      message_path: messagePath,
      storage_path: audio_path,
      sender_uid: input.senderUid,
      expires_at: audio_expires_at,
      expired: false,
      created_at: now,
    }).catch(() => {});
  }

  const previewText = cleanText
    ? cleanText.slice(0, 90)
    : cleanTranscript
      ? `Voice note: ${cleanTranscript.slice(0, 80)}`
      : "Sent a voice message";

  triggerPush({
    eventType: "chat_message",
    eventId: `${input.societyId}__${input.roomId}__${msgId}`,
    societyId: input.societyId,
    title: `${input.roomLabel} · ${input.senderName}`,
    body: previewText,
  });

  return msgId;
}

export async function toggleChatReaction(opts: {
  societyId: string;
  roomId: string;
  msg: ChatMessage;
  emoji: string;
  userId: string;
}): Promise<void> {
  const db = getFirebaseFirestore();
  const nextReactions: Record<string, string[]> = { ...opts.msg.reactions };
  const currentList = nextReactions[opts.emoji] ?? [];
  const exists = currentList.includes(opts.userId);
  const updated = exists ? currentList.filter((id) => id !== opts.userId) : [...currentList, opts.userId];
  if (updated.length > 0) {
    nextReactions[opts.emoji] = updated;
  } else {
    delete nextReactions[opts.emoji];
  }
  await updateDoc(doc(db, "societies", opts.societyId, "chat_rooms", opts.roomId, "messages", opts.msg.id), {
    reactions: nextReactions,
  });
}

export async function togglePinChatMessage(societyId: string, roomId: string, msgId: string, pinned: boolean): Promise<void> {
  const db = getFirebaseFirestore();
  await updateDoc(doc(db, "societies", societyId, "chat_rooms", roomId, "messages", msgId), { pinned });
}

export async function deleteChatMessage(societyId: string, roomId: string, msg: ChatMessage): Promise<void> {
  const db = getFirebaseFirestore();
  await deleteDoc(doc(db, "societies", societyId, "chat_rooms", roomId, "messages", msg.id));
  if (msg.audio_path) {
    const { deleteAnnouncementVoice } = await import("@/lib/announcement-voice");
    await deleteAnnouncementVoice(msg.audio_path);
  }
}
