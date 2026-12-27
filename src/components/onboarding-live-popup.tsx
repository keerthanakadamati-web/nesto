import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { BellRing, UserPlus, X } from "lucide-react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { enableThisDevice, isThisDeviceEnabled, playNotificationSound, showLocalDeviceNotification, unlockNotificationAudio } from "@/lib/push-client";
import { useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

type OnboardingPopupItem = {
  id: string;
  flatNumber: string;
  ownerName: string;
  occupancy: string;
};

/**
 * Listens in real time for new self-onboarding submissions (`flat_registrations`) for the active society
 * and pops up an instant in-app card (+ sound / OS notification) for the President and Secretary.
 */
export function OnboardingLivePopup() {
  const { role, userId, societyId, loading } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const navigate = useNavigate();
  const [popups, setPopups] = useState<OnboardingPopupItem[]>([]);
  const [pushReady, setPushReady] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);
  const slugRef = useRef(activeSlug);
  slugRef.current = activeSlug;

  const isEligible = !loading && Boolean(userId) && Boolean(societyId) && (role === "president" || role === "secretary");

  useEffect(() => {
    if (!isEligible) return;
    if (typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator) {
      setPushReady(true);
      void isThisDeviceEnabled().then(setPushEnabled).catch(() => {});
    }
  }, [isEligible]);

  useEffect(() => {
    if (!isEligible || !societyId) {
      seenIdsRef.current.clear();
      initialLoadedRef.current = false;
      setPopups([]);
      return;
    }

    const db = getFirebaseFirestore();
    const q = query(collection(db, "flat_registrations"), where("society_id", "==", societyId));

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        if (!initialLoadedRef.current) {
          snap.docs.forEach((d) => seenIdsRef.current.add(d.id));
          initialLoadedRef.current = true;
          return;
        }

        const newlySubmitted: OnboardingPopupItem[] = [];
        for (const change of snap.docChanges()) {
          if (change.type !== "added") continue;
          const d = change.doc;
          if (seenIdsRef.current.has(d.id)) continue;
          seenIdsRef.current.add(d.id);
          const data = d.data();
          if (data["status"] !== "pending") continue;
          if (!belongsToSociety(data["society_id"], societyId)) continue;
          newlySubmitted.push({
            id: d.id,
            flatNumber: String(data["flat_number"] ?? "—"),
            ownerName: String(data["owner_name"] ?? "Resident"),
            occupancy: String(data["occupancy"] ?? "owner") === "rented" ? "Rented" : "Owner",
          });
        }

        if (newlySubmitted.length > 0) {
          setPopups((prev) => [...newlySubmitted, ...prev].slice(0, 3));
          playNotificationSound();
          const targetUrl = societyPath("/approvals", slugRef.current);
          for (const item of newlySubmitted.slice(0, 2)) {
            void showLocalDeviceNotification({
              title: "New flat onboarding submitted",
              body: `Flat ${item.flatNumber} · ${item.ownerName} (${item.occupancy}) is waiting for approval.`,
              url: targetUrl,
              tag: `reg-${item.id}`,
            });
          }
          window.dispatchEvent(new Event("registrations-changed"));
        }
      },
      () => {
        // Ignore transient permission/network drops; NotificationBell polling acts as fallback.
      },
    );

    return () => {
      unsubscribe();
      seenIdsRef.current.clear();
      initialLoadedRef.current = false;
    };
  }, [isEligible, societyId]);

  if (!isEligible || popups.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md flex-col gap-2 sm:inset-x-auto sm:right-4 sm:top-4 sm:w-full"
    >
      {popups.map((item) => (
        <div
          key={item.id}
          className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-2xl ring-1 ring-slate-900/5"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
            <UserPlus className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-[#13234a]">New flat onboarding submitted</p>
            <p className="mt-0.5 text-xs font-medium text-slate-600">
              Flat {item.flatNumber} · {item.ownerName} ({item.occupancy}) is waiting for approval.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-full bg-[#13234a] px-3.5 text-xs font-bold text-white hover:bg-[#1a3166]"
                onClick={() => {
                  setPopups((prev) => prev.filter((p) => p.id !== item.id));
                  void navigate({ to: societyPath("/approvals", activeSlug) as never });
                }}
              >
                Review &amp; Approve →
              </Button>
              {pushReady && !pushEnabled && userId ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={enablingPush}
                  className="h-8 rounded-full px-3 text-xs"
                  onClick={async () => {
                    setEnablingPush(true);
                    unlockNotificationAudio();
                    try {
                      await enableThisDevice(userId);
                      setPushEnabled(true);
                    } catch {
                      // Ignore permission denial.
                    } finally {
                      setEnablingPush(false);
                    }
                  }}
                >
                  <BellRing className="mr-1 size-3.5" />
                  {enablingPush ? "Turning on…" : "Turn on device alerts"}
                </Button>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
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
