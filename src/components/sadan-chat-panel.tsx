import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Lock,
  Maximize2,
  MessageCircle,
  Mic,
  Pin,
  Reply,
  Send,
  Shield,
  SmilePlus,
  Square,
  Trash2,
  Unlock,
  Users,
  Wrench,
  X,
} from "lucide-react";

import { Notice } from "@/components/app-ui";
import { NainaAgentIcon } from "@/components/naina-icon";
import { Button } from "@/components/ui/button";
import {
  SpeakToTypeControl,
  VoiceClipPreviewCard,
  VoiceNoteBubble,
  useVoiceClipRecorder,
  type CapturedVoiceClip,
} from "@/components/voice-note-ui";
import {
  CHAT_MAX_VOICE_BYTES,
  CHAT_MAX_VOICE_DURATION_SEC,
  CHAT_VOICE_RETENTION_DAYS,
  CHAT_VOICE_SAMPLE_RATE,
  formatVoiceDuration,
} from "@/lib/announcement-voice";
import {
  CHAT_QUICK_REPLIES,
  CHAT_REACTIONS,
  canAccessChatRoom,
  deleteChatMessage,
  directChatRoomId,
  isComplaintIntentText,
  mapChatFlatDocs,
  markSocietyChatSeen,
  sendChatMessage,
  setChatRoomLock,
  subscribeChatMessages,
  subscribeChatRoomMeta,
  toggleChatReaction,
  togglePinChatMessage,
  type ChatFlatOption,
  type ChatMessage,
} from "@/lib/chat";
import { loadUserMemberFlats } from "@/lib/flat-membership";
import { isCommittee, roleLabel } from "@/lib/permissions";
import { usePortalMode } from "@/lib/portal-mode";
import { useSessionRole } from "@/lib/session";
import { loadSocietyDocs } from "@/lib/society-db";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import type { DictationLang } from "@/lib/speech-to-text";

const formatChatTime = (iso: string) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

function appendDictated(current: string, spoken: string) {
  const clean = spoken.trim();
  if (!clean) return current;
  return current.trim() ? `${current.trim()} ${clean}` : clean;
}

export function SadanChatPanel({
  mode = "drawer",
  onClose,
  onSwitchToNaina,
  onExpandFull,
}: {
  mode?: "drawer" | "page";
  onClose?: () => void;
  onSwitchToNaina?: () => void;
  onExpandFull?: () => void;
}) {
  const navigate = useNavigate();
  const { role, loading, userId, name, societyId, societyName } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const committee = isCommittee(role);
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";

  const [flats, setFlats] = useState<ChatFlatOption[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<string>("general");
  const [selectedDirectFlatId, setSelectedDirectFlatId] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [limitCount, setLimitCount] = useState(40);
  const [roomLocked, setRoomLocked] = useState(false);
  const [draft, setDraft] = useState("");
  const [voiceClip, setVoiceClip] = useState<CapturedVoiceClip | null>(null);
  const [dictationLang, setDictationLang] = useState<DictationLang>("en-IN");
  const [replyTo, setReplyTo] = useState<{ id: string; senderName: string; preview: string } | null>(null);
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const {
    recording: recordingVoice,
    seconds: voiceSeconds,
    error: voiceError,
    startRecording: startVoiceRecording,
    stopRecording: stopVoiceRecording,
    clearClip: clearVoiceClip,
  } = useVoiceClipRecorder({
    maxDurationSec: CHAT_MAX_VOICE_DURATION_SEC,
    targetSampleRate: CHAT_VOICE_SAMPLE_RATE,
    maxBytes: CHAT_MAX_VOICE_BYTES,
    lang: dictationLang,
    clip: voiceClip,
    onChangeClip: setVoiceClip,
  });

  useEffect(() => {
    if (loading || !userId || !societyId) return;
    let active = true;
    (async () => {
      if (committee) {
        const docs = await loadSocietyDocs("flats", societyId).catch(() => []);
        const list = mapChatFlatDocs(docs);
        if (active) {
          setFlats(list);
          if (list.length > 0 && (!selectedDirectFlatId || !list.some((x) => x.id === selectedDirectFlatId))) {
            setSelectedDirectFlatId(list[0]!.id);
          }
        }
      } else {
        const { ownerDocs, tenantDocs } = await loadUserMemberFlats(userId, societyId).catch(() => ({
          ownerDocs: [],
          tenantDocs: [],
        }));
        const pickedDocs = isTenantView
          ? portal.activeTenantFlatId
            ? tenantDocs.filter((f) => f.id === portal.activeTenantFlatId)
            : tenantDocs
          : ownerDocs;
        const list = mapChatFlatDocs(pickedDocs);
        if (active) {
          setFlats(list);
          if (list.length > 0 && (!selectedDirectFlatId || !list.some((x) => x.id === selectedDirectFlatId))) {
            setSelectedDirectFlatId(list[0]!.id);
          }
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loading, userId, societyId, committee, isTenantView, portal.activeTenantFlatId]);

  const allowedFlatIds = useMemo(() => flats.map((f) => f.id), [flats]);
  const activeDirectRoom = selectedDirectFlatId ? directChatRoomId(selectedDirectFlatId) : "";
  const effectiveRoomId = selectedRoom === "direct" ? activeDirectRoom || "general" : selectedRoom;

  const canAccess = useMemo(
    () =>
      canAccessChatRoom(effectiveRoomId, {
        role,
        isTenantView,
        allowedFlatIds,
      }),
    [effectiveRoomId, role, isTenantView, allowedFlatIds],
  );

  useEffect(() => {
    if (!canAccess && selectedRoom !== "general") {
      setSelectedRoom("general");
    }
  }, [canAccess, selectedRoom]);

  useEffect(() => {
    if (!societyId || !effectiveRoomId || !canAccess) return;
    const unsubMsgs = subscribeChatMessages({
      societyId,
      roomId: effectiveRoomId,
      limitCount,
      isCommitteeMember: committee,
      onUpdate: (rows) => {
        setMessages(rows);
        setError("");
        if (userId) markSocietyChatSeen(societyId, userId);
      },
      onError: () => {
        setError("Could not load messages for this chat room.");
      },
    });
    const unsubMeta = subscribeChatRoomMeta(societyId, effectiveRoomId, (meta) => {
      setRoomLocked(meta.locked_for_residents);
    });
    return () => {
      unsubMsgs();
      unsubMeta();
    };
  }, [societyId, effectiveRoomId, limitCount, committee, canAccess, userId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, effectiveRoomId]);

  const roomTabs = useMemo(() => {
    const tabs: { id: string; label: string; icon: typeof MessageCircle }[] = [
      { id: "general", label: "Society", icon: Users },
    ];
    if (committee || !isTenantView) {
      tabs.push({ id: "owners", label: "Owners", icon: Users });
    }
    if (committee) {
      tabs.push({ id: "committee", label: "Committee", icon: Shield });
    }
    if (flats.length > 0) {
      tabs.push({ id: "direct", label: "Direct", icon: MessageCircle });
    }
    return tabs;
  }, [committee, isTenantView, flats.length]);

  const activeRoomLabel = useMemo(() => {
    if (effectiveRoomId === "general") return "SADANCHAT · Society";
    if (effectiveRoomId === "owners") return "SADANCHAT · Owners";
    if (effectiveRoomId === "committee") return "SADANCHAT · Committee";
    const f = flats.find((x) => x.id === selectedDirectFlatId);
    return f ? `Flat ${f.flat_number} ↔ Committee` : "Direct Chat";
  }, [effectiveRoomId, flats, selectedDirectFlatId]);

  const pinnedMessages = useMemo(() => messages.filter((m) => m.pinned), [messages]);
  const showComplaintHint = useMemo(() => isComplaintIntentText(draft), [draft]);
  const senderFlatLabel = useMemo(() => {
    if (committee) return roleLabel(role);
    return flats[0]?.flat_number ? `Flat ${flats[0].flat_number}` : "Resident";
  }, [committee, role, flats]);

  const postingBlocked = effectiveRoomId === "general" && roomLocked && !committee;

  async function handleSend(customText?: string) {
    if (!societyId || !userId || !canAccess || postingBlocked) return;
    const textToSend = (customText ?? draft).trim();
    const clipToSend = customText ? null : voiceClip;
    if (!textToSend && !clipToSend) {
      setError("Type a message, tap Speak, or record a voice note.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await sendChatMessage({
        societyId,
        roomId: effectiveRoomId,
        roomLabel: activeRoomLabel,
        senderUid: userId,
        senderName: name || roleLabel(role) || "Resident",
        senderRole: role,
        senderFlatNumber: senderFlatLabel,
        text: textToSend,
        replyTo,
        voice: clipToSend
          ? {
              blob: clipToSend.blob,
              ext: clipToSend.ext,
              durationSec: clipToSend.durationSec,
              transcript: clipToSend.transcript,
            }
          : null,
      });
      if (!customText) {
        setDraft("");
        if (voiceClip?.previewUrl) URL.revokeObjectURL(voiceClip.previewUrl);
        setVoiceClip(null);
      }
      setReplyTo(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="p-4">
        <Notice tone="info">Loading SADANCHAT…</Notice>
      </div>
    );
  }

  if (!societyId) {
    return (
      <div className="p-4">
        <Notice tone="info">Select a society first to open SADANCHAT.</Notice>
      </div>
    );
  }

  const complaintsHref = societyPath("/complaints", activeSlug);
  const homeHref = societyPath(committee ? "/dashboard" : isTenantView ? "/my-maintenance" : "/my-flat", activeSlug);

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-white">
      {/* Slim Navy header bar — keeps SADANCHAT full and unobstructed on mobile */}
      <header className="shrink-0 bg-[#13234a] px-3 py-2.5 text-white sm:px-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {mode === "page" ? (
              <Link
                to={homeHref as never}
                aria-label="Back to Home"
                title="Back to Home"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <ArrowLeft className="size-4" />
              </Link>
            ) : null}
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-500/25 ring-1 ring-sky-300/40">
              <MessageCircle className="size-4 text-sky-200" />
            </span>
            <p className="shrink-0 whitespace-nowrap text-sm font-extrabold tracking-wide text-white">SADANCHAT</p>
            {mode === "page" && societyName ? (
              <span className="hidden truncate rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200 sm:inline">
                {societyName}
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onSwitchToNaina ? (
              <button
                type="button"
                onClick={onSwitchToNaina}
                title="Switch to Naina"
                aria-label="Switch to Naina"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 py-0.5 pl-1 pr-2.5 text-[11px] font-bold whitespace-nowrap text-white ring-1 ring-[#38bdf8]/45 hover:bg-white/25"
              >
                <span className="flex size-5 items-center justify-center rounded-full bg-[#13234a] ring-1 ring-[#38bdf8]/60">
                  <NainaAgentIcon className="size-3.5" />
                </span>
                <span>Naina</span>
              </button>
            ) : null}
            {mode === "drawer" && onExpandFull ? (
              <button
                type="button"
                onClick={onExpandFull}
                title="Open full screen"
                aria-label="Open SADANCHAT full screen"
                className="inline-flex items-center justify-center rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <Maximize2 className="size-3.5" />
              </button>
            ) : null}
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                title="Close SADANCHAT"
                aria-label="Close SADANCHAT"
                className="inline-flex items-center justify-center rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {roomTabs.map((tab) => {
            const Icon = tab.icon;
            const active = selectedRoom === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedRoom(tab.id);
                  setReplyTo(null);
                  setLimitCount(40);
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  active ? "bg-white text-[#13234a] shadow-xs" : "bg-white/15 text-sky-100 hover:bg-white/25"
                }`}
              >
                <Icon className="size-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {selectedRoom === "direct" && flats.length > 0 ? (
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/10 px-2.5 py-1.5">
            <span className="shrink-0 text-[11px] font-semibold text-sky-200">
              {committee ? "Flat:" : "Your flat:"}
            </span>
            {flats.length === 1 && !committee ? (
              <span className="truncate text-xs font-extrabold text-white">
                Flat {flats[0]!.flat_number} ↔ Committee
              </span>
            ) : (
              <select
                aria-label="Choose flat chat"
                value={selectedDirectFlatId}
                onChange={(e) => setSelectedDirectFlatId(e.target.value)}
                className="min-w-0 flex-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-[#13234a] outline-none"
              >
                {flats.map((f) => (
                  <option key={f.id} value={f.id} className="text-slate-900">
                    Flat {f.flat_number}
                    {f.resident_name ? ` · ${f.resident_name}` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : null}
      </header>

      {/* Clear Controls & Retention Strip */}
      <div className="shrink-0 space-y-1 border-b border-sky-100 bg-sky-50/90 px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {committee && effectiveRoomId === "general" ? (
              <button
                type="button"
                onClick={() => void setChatRoomLock(societyId, "general", !roomLocked)}
                title={
                  roomLocked
                    ? "Only committee can post in Society chat right now. Tap to let everyone post."
                    : "Everyone in the society can post here. Tap to restrict posting to Committee only."
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-bold transition ${
                  roomLocked
                    ? "border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200"
                    : "border-slate-200 bg-white text-[#13234a] hover:bg-slate-100"
                }`}
              >
                {roomLocked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                <span>{roomLocked ? "Committee only" : "Open: All can post"}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                onClose?.();
                void navigate({ to: complaintsHref as never });
              }}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-bold text-[#13234a] hover:bg-slate-100"
              title="Report repair or issue in Complaints"
            >
              <Wrench className="size-3" />
              <span>Report Issue</span>
            </button>
          </div>
          <span className="text-slate-600">
            Text saved forever · Audio clears after {CHAT_VOICE_RETENTION_DAYS}d
          </span>
        </div>
      </div>

      {pinnedMessages.length > 0 ? (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50/90 px-3 py-1 text-xs text-amber-950">
          <div className="flex items-center gap-1.5 truncate">
            <Pin className="size-3 shrink-0 text-amber-700" />
            <span className="truncate">
              <strong className="font-bold">{pinnedMessages[0]?.sender_name}:</strong>{" "}
              {pinnedMessages[0]?.text || pinnedMessages[0]?.transcript || "Voice message"}
              {pinnedMessages.length > 1 ? ` (+${pinnedMessages.length - 1})` : ""}
            </span>
          </div>
        </div>
      ) : null}

      {/* Chat message stream with blurred SadanCloud logo watermark */}
      <div className="relative flex-1 overflow-hidden bg-gradient-to-br from-[#e0e7ff]/60 via-white to-[#dbeafe]/75">
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6" aria-hidden="true">
          <img
            src="/sadancloud-logo.png?v=4"
            alt=""
            className="w-56 max-w-[75%] select-none object-contain opacity-[0.16] blur-[1.5px]"
          />
        </div>

        <div className="relative z-10 h-full space-y-2.5 overflow-y-auto p-3">
          {messages.length >= limitCount ? (
            <div className="pb-1 text-center">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setLimitCount((c) => c + 40)}
                className="rounded-full bg-white/90 text-xs shadow-xs"
              >
                Load earlier
              </Button>
            </div>
          ) : null}

          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-slate-600">
              <MessageCircle className="mb-2 size-7 text-[#13234a]/50" />
              <p className="text-sm font-bold text-[#13234a]">No messages yet</p>
              <p className="mt-1 text-xs">Send a message, tap Speak, or record a voice note.</p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender_uid === userId;
              const canDelete = committee || mine;
              const reactionEntries = Object.entries(m.reactions).filter(([, list]) => list.length > 0);
              const pickerOpen = openPickerId === m.id;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  <div
                    className={`max-w-[88%] space-y-1.5 rounded-2xl px-3 py-2 ${
                      mine
                        ? "rounded-br-sm bg-gradient-to-br from-[#13234a] to-[#1d4ed8] text-white shadow-md"
                        : "rounded-bl-sm border border-slate-200/90 bg-white/90 text-slate-900 shadow-xs backdrop-blur-sm"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`font-extrabold ${mine ? "text-sky-100" : "text-sky-800"}`}>
                          {mine ? "You" : m.sender_name}
                        </span>
                        {m.sender_flat_number ? (
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-semibold ${
                              mine ? "bg-white/15 text-sky-100" : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {m.sender_flat_number}
                          </span>
                        ) : null}
                        {m.pinned ? (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-300 px-1.5 py-0.5 font-bold text-[#13234a]">
                            <Pin className="size-2.5" />
                            Pin
                          </span>
                        ) : null}
                      </div>
                      <span className={mine ? "text-sky-200" : "text-slate-400"}>
                        {formatChatTime(m.created_at)}
                      </span>
                    </div>

                    {m.reply_to_preview ? (
                      <div
                        className={`rounded-lg border-l-2 px-2 py-1 text-xs ${
                          mine
                            ? "border-sky-300 bg-white/10 text-sky-100"
                            : "border-[#13234a] bg-slate-50/90 text-slate-600"
                        }`}
                      >
                        <span className={`font-semibold ${mine ? "text-white" : "text-[#13234a]"}`}>
                          {m.reply_to_sender}:{" "}
                        </span>
                        {m.reply_to_preview}
                      </div>
                    ) : null}

                    {m.text ? (
                      <p
                        className={`whitespace-pre-wrap break-words text-sm leading-relaxed ${
                          mine ? "text-white" : "text-slate-900"
                        }`}
                      >
                        {m.text}
                      </p>
                    ) : null}

                    {m.audio_path || m.audio_expired ? (
                      <VoiceNoteBubble
                        audioPath={m.audio_path}
                        durationSec={m.audio_duration_sec}
                        expired={m.audio_expired}
                        transcript={m.transcript}
                        retentionDays={CHAT_VOICE_RETENTION_DAYS}
                      />
                    ) : null}

                    {pickerOpen ? (
                      <div className="flex flex-wrap items-center gap-1 rounded-full bg-white/95 p-1 shadow-md ring-1 ring-slate-200">
                        {CHAT_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              setOpenPickerId(null);
                              if (!userId) return;
                              void toggleChatReaction({
                                societyId,
                                roomId: effectiveRoomId,
                                msg: m,
                                emoji,
                                userId,
                              });
                            }}
                            className="rounded-full px-2 py-0.5 text-sm transition hover:bg-slate-100"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {reactionEntries.map(([emoji, list]) => {
                          const reacted = Boolean(userId && list.includes(userId));
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                if (!userId) return;
                                void toggleChatReaction({
                                  societyId,
                                  roomId: effectiveRoomId,
                                  msg: m,
                                  emoji,
                                  userId,
                                });
                              }}
                              className={`rounded-full px-2 py-0.5 text-xs font-bold transition ${
                                mine
                                  ? reacted
                                    ? "bg-white text-[#13234a]"
                                    : "bg-white/20 text-white hover:bg-white/30"
                                  : reacted
                                    ? "bg-[#13234a] text-white"
                                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {emoji} {list.length}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-label="React to message"
                          onClick={() => setOpenPickerId(pickerOpen ? null : m.id)}
                          className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-xs transition ${
                            mine
                              ? "text-sky-200 hover:bg-white/15 hover:text-white"
                              : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          }`}
                        >
                          <SmilePlus className="size-3.5" />
                        </button>
                      </div>

                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                          mine ? "text-sky-200" : "text-slate-500"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTo({
                              id: m.id,
                              senderName: m.sender_name,
                              preview: m.text || m.transcript || "Voice message",
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${
                            mine ? "hover:bg-white/15 hover:text-white" : "hover:bg-slate-100"
                          }`}
                        >
                          <Reply className="size-3" />
                          Reply
                        </button>
                        {committee ? (
                          <button
                            type="button"
                            onClick={() => void togglePinChatMessage(societyId, effectiveRoomId, m.id, !m.pinned)}
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${
                              mine ? "hover:bg-white/15 hover:text-white" : "hover:bg-slate-100"
                            }`}
                          >
                            <Pin className="size-3" />
                            {m.pinned ? "Unpin" : "Pin"}
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => void deleteChatMessage(societyId, effectiveRoomId, m)}
                            aria-label="Delete message"
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${
                              mine ? "text-rose-200 hover:bg-white/15 hover:text-white" : "text-red-600 hover:bg-red-50"
                            }`}
                          >
                            <Trash2 className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Compact Sample 2 Bottom Composer */}
      <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-white px-2.5 py-2">
        {error ? <Notice tone="error">{error}</Notice> : null}

        {showComplaintHint ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-950">
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="size-3.5 shrink-0 text-amber-700" />
              Report repairs in Complaints
            </span>
            <Link
              to={complaintsHref as never}
              onClick={() => onClose?.()}
              className="rounded-lg bg-amber-600 px-2.5 py-1 font-bold text-white hover:bg-amber-700"
            >
              Open Complaints →
            </Link>
          </div>
        ) : null}

        {postingBlocked ? (
          <Notice tone="info">Committee paused replies in Society room. Use Direct or Complaints.</Notice>
        ) : (
          <>
            {replyTo ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-bold text-[#13234a]">Replying to {replyTo.senderName}: </span>
                  <span className="text-slate-600">{replyTo.preview}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="font-bold text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            ) : null}

            {voiceClip ? <VoiceClipPreviewCard clip={voiceClip} onRemove={clearVoiceClip} /> : null}
            {voiceError ? <p className="text-xs font-medium text-red-600">{voiceError}</p> : null}

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {CHAT_QUICK_REPLIES.map((quick) => (
                <button
                  key={quick}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSend(quick)}
                  className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {quick}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy || Boolean(voiceClip)}
                onClick={recordingVoice ? () => void stopVoiceRecording() : () => void startVoiceRecording()}
                title={recordingVoice ? "Stop voice recording" : "Record voice note"}
                aria-label={recordingVoice ? "Stop voice recording" : "Record voice note"}
                className={`inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-full border text-xs font-extrabold transition ${
                  recordingVoice
                    ? "animate-pulse border-red-300 bg-red-600 px-3 text-white"
                    : "w-10 border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                }`}
              >
                {recordingVoice ? <Square className="size-3.5 fill-current" /> : <Mic className="size-4" />}
                {recordingVoice ? <span>{formatVoiceDuration(voiceSeconds)}</span> : null}
              </button>

              <div className="flex min-w-0 flex-1 items-center gap-1 rounded-full border border-slate-200 bg-slate-50/70 px-3 py-1.5 shadow-xs focus-within:border-[#13234a] focus-within:bg-white">
                <input
                  type="text"
                  value={draft}
                  maxLength={2000}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="Message…"
                  className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
                />
                <SpeakToTypeControl
                  compact
                  lang={dictationLang}
                  onLangChange={setDictationLang}
                  onAppendText={(chunk) => setDraft((prev) => appendDictated(prev, chunk))}
                  disabled={busy || recordingVoice}
                />
              </div>

              <Button
                type="button"
                disabled={busy || recordingVoice || (!draft.trim() && !voiceClip)}
                onClick={() => void handleSend()}
                aria-label="Send message"
                className="h-10 w-10 shrink-0 rounded-full bg-[#13234a] p-0 text-xs font-extrabold text-white shadow hover:bg-[#1c3266]"
              >
                <Send className="size-4" />
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
