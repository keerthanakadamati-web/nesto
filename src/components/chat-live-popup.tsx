import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { MessageCircle, X } from "lucide-react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { formatVoiceDuration } from "@/lib/announcement-voice";
import { markSocietyChatSeen } from "@/lib/chat";
import { loadUserMemberFlats } from "@/lib/flat-membership";
import { isEncryptedPayload } from "@/lib/pii-crypto";
import { isCommittee } from "@/lib/permissions";
import { usePortalMode } from "@/lib/portal-mode";
import {
  playNotificationSound,
  showLocalDeviceNotification,
} from "@/lib/push-client";
import { useSessionRole } from "@/lib/session";
import { societyPath, stripSocietySlug, useActiveSocietySlug } from "@/lib/society-url";

type ChatPopupItem = {
  id: string;
  roomLabel: string;
  senderName: string;
  senderFlat: string | null;
  preview: string;
};

/**
 * Listens in real time for new Society Chat messages across rooms the signed-in user can access
 * and shows an instant top-of-screen pop-up card (+ chime & OS notification) when not already on `/chat`.
 */
export function ChatLivePopup() {
  const { role, userId, societyId, loading } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const { pathname: rawPathname } = useLocation();
  const cleanPathname = stripSocietySlug(rawPathname, activeSlug);
  const navigate = useNavigate();

  const [popups, setPopups] = useState<ChatPopupItem[]>([]);
  const [flatRooms, setFlatRooms] = useState<string[]>([]);

  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const slugRef = useRef(activeSlug);
  const pathRef = useRef(cleanPathname);
  slugRef.current = activeSlug;
  pathRef.current = cleanPathname;

  const committee = isCommittee(role);
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";
  const isEligible = !loading && Boolean(userId) && Boolean(societyId) && Boolean(role);

  useEffect(() => {
    if (!isEligible || !userId || !societyId || committee) {
      setFlatRooms([]);
      return;
    }
    let active = true;
    void loadUserMemberFlats(userId, societyId)
      .then(({ ownerDocs, tenantDocs }) => {
        if (!active) return;
        const picked = isTenantView
          ? portal.activeTenantFlatId
            ? tenantDocs.filter((f) => f.id === portal.activeTenantFlatId)
            : tenantDocs
          : ownerDocs;
        setFlatRooms(picked.map((f) => `direct_${f.id}`));
      })
      .catch(() => {
        if (active) setFlatRooms([]);
      });
    return () => {
      active = false;
    };
  }, [isEligible, userId, societyId, committee, isTenantView, portal.activeTenantFlatId]);

  useEffect(() => {
    if (!isEligible || !societyId || !userId) {
      seenMsgIdsRef.current.clear();
      setPopups([]);
      return;
    }

    const rooms: Array<{ id: string; label: string }> = [{ id: "general", label: "SADANCHAT" }];
    if (committee || !isTenantView) {
      rooms.push({ id: "owners", label: "SADANCHAT · Owners" });
    }
    if (committee) {
      rooms.push({ id: "committee", label: "SADANCHAT · Committee" });
    }
    for (const dr of flatRooms.slice(0, 3)) {
      rooms.push({ id: dr, label: "SADANCHAT · Direct" });
    }

    const db = getFirebaseFirestore();
    const unsubs = rooms.map((room) => {
      let initialDone = false;
      const q = query(
        collection(db, "societies", societyId, "chat_rooms", room.id, "messages"),
        orderBy("created_at", "desc"),
        limit(5),
      );
      return onSnapshot(
        q,
        (snap) => {
          if (!initialDone) {
            snap.docs.forEach((d) => seenMsgIdsRef.current.add(d.id));
            initialDone = true;
            return;
          }

          const incoming: ChatPopupItem[] = [];
          for (const change of snap.docChanges()) {
            if (change.type !== "added") continue;
            const d = change.doc;
            if (seenMsgIdsRef.current.has(d.id)) continue;
            seenMsgIdsRef.current.add(d.id);

            const data = d.data();
            const senderUid = String(data["sender_uid"] ?? "");
            if (!senderUid || senderUid === userId) continue;

            const rawText = String(data["text"] ?? "").trim();
            const rawTranscript = String(data["transcript"] ?? "").trim();
            const hasAudio = Boolean(data["audio_path"]);
            const durSec = typeof data["audio_duration_sec"] === "number" ? data["audio_duration_sec"] : null;

            let preview = "New message";
            if (rawText && !isEncryptedPayload(rawText)) {
              preview = rawText.slice(0, 100);
            } else if (rawTranscript && !isEncryptedPayload(rawTranscript)) {
              preview = `Voice: ${rawTranscript.slice(0, 90)}`;
            } else if (hasAudio) {
              preview = `Voice message (${formatVoiceDuration(durSec)})`;
            }

            incoming.push({
              id: d.id,
              roomLabel: room.label,
              senderName: String(data["sender_name"] ?? "Member"),
              senderFlat: typeof data["sender_flat_number"] === "string" ? data["sender_flat_number"] : null,
              preview,
            });
          }

          if (incoming.length === 0) return;

          const hidden = typeof document !== "undefined" && document.hidden;
          const onChatPage = pathRef.current === "/chat";

          if (!onChatPage) {
            setPopups((prev) => [...incoming, ...prev].slice(0, 3));
            playNotificationSound();
            for (const item of incoming.slice(0, 2)) {
              window.setTimeout(() => {
                setPopups((prev) => prev.filter((p) => p.id !== item.id));
              }, 10_000);
            }
          }

          if (!onChatPage || hidden) {
            const targetUrl = societyPath("/chat", slugRef.current);
            for (const item of incoming.slice(0, 2)) {
              void showLocalDeviceNotification({
                title: `${item.roomLabel} · ${item.senderName}${item.senderFlat ? ` (${item.senderFlat})` : ""}`,
                body: item.preview,
                url: targetUrl,
                tag: `chat-${item.id}`,
              });
            }
          }
        },
        () => {
          // Ignore transient network/permission errors
        },
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isEligible, societyId, userId, committee, isTenantView, flatRooms]);

  if (!isEligible || popups.length === 0 || cleanPathname === "/chat") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md flex-col gap-2 sm:inset-x-auto sm:right-4 sm:top-4 sm:w-full"
    >
      {popups.map((item) => (
        <div
          key={item.id}
          className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-teal-200 bg-white p-3.5 shadow-2xl ring-1 ring-slate-900/5"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
            <MessageCircle className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-[#13234a]">
              {item.roomLabel} · {item.senderName}
              {item.senderFlat ? ` (${item.senderFlat})` : ""}
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs font-medium text-slate-600">{item.preview}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-full bg-[#13234a] px-3.5 text-xs font-bold text-white hover:bg-[#1a3166]"
                onClick={() => {
                  setPopups((prev) => prev.filter((p) => p.id !== item.id));
                  if (societyId && userId) markSocietyChatSeen(societyId, userId);
                  window.dispatchEvent(new Event("open-sadan-chat"));
                }}
              >
                Open SADANCHAT →
              </Button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss chat notification"
            onClick={() => setPopups((prev) => prev.filter((p) => p.id !== item.id))}
            className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
