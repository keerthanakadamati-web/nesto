// Browser-side notification sign-up. Call only from effects or click handlers.
import { collection, doc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { getPushPublicKey, notifyPushEvent, type PushEventInput } from "@/lib/push.functions";

export type PushSupport = "ready" | "unsupported" | "ios-install" | "preview" | "blocked";

const WORKER = "/push-sw.js";
const ALERT_DEDUP_PREFIX = "sadan-alert-sent:";
const DEVICE_ACTIVE_PREFIX = "sadan-push-active:";

let audioCtx: AudioContext | null = null;
let audioUnlocked = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioCtx ??= new Ctor();
  return audioCtx;
}

/** Unlocks Web Audio on user interaction so foreground chimes work on mobile browsers. */
export function unlockNotificationAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  audioUnlocked = true;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => undefined);
  }
}

if (typeof window !== "undefined") {
  const markGesture = () => {
    audioUnlocked = true;
    if (audioCtx?.state === "suspended") {
      void audioCtx.resume().catch(() => undefined);
    }
  };
  window.addEventListener("pointerdown", markGesture, { passive: true });
  window.addEventListener("keydown", markGesture, { passive: true });
}

/** Plays a short, gentle two-tone chime in the active tab when alerts arrive. */
export function playNotificationSound(): void {
  if (typeof window === "undefined" || !audioUnlocked) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, dur: 0.14 },
      { freq: 1174.66, start: 0.14, dur: 0.22 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.16, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
  } catch {
    // Ignore audio blocked errors.
  }
}

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function subscriptionDocId(userId: string, endpoint: string): string {
  const uidPart = userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20) || "u";
  const epPart = btoa(endpoint).replace(/[^a-zA-Z0-9]/g, "").slice(-42);
  return `${uidPart}_${epPart}`;
}

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (window.self !== window.top) return "preview";
  if (isIos() && !isInstalled()) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ready";
}

function keyBytes(base64url: string) {
  const s = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function findPushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const all = await navigator.serviceWorker.getRegistrations().catch(() => []);
  const matching = all.find((r) => (r.active ?? r.installing ?? r.waiting)?.scriptURL.endsWith(WORKER));
  if (matching) return matching;
  const direct = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.getRegistration(WORKER));
  if (direct) return direct;
  return all[0] ?? null;
}

async function currentSubscription() {
  const reg = await findPushRegistration();
  if (!reg) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<{ endpoint: string; p256dh: string; auth: string } | null> {
  const sub = await currentSubscription();
  const json = sub?.toJSON();
  if (!json?.endpoint || !json.keys?.["p256dh"] || !json.keys?.["auth"]) return null;
  return { endpoint: json.endpoint, p256dh: json.keys["p256dh"], auth: json.keys["auth"] };
}

function setCachedDeviceState(userId: string, endpoint: string | null) {
  try {
    const key = `${DEVICE_ACTIVE_PREFIX}${userId}`;
    if (endpoint) localStorage.setItem(key, endpoint);
    else localStorage.removeItem(key);
  } catch {
    // Ignore storage restriction.
  }
}

function getCachedDeviceEndpoint(userId: string): string | null {
  try {
    return localStorage.getItem(`${DEVICE_ACTIVE_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

/** True when this device is signed up and still on record for this user. */
export async function isThisDeviceEnabled(): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  let sub = await currentSubscription();
  if (!sub && "serviceWorker" in navigator) {
    await Promise.race([navigator.serviceWorker.ready.catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
    sub = await currentSubscription();
  }
  if (!sub) return false;
  const user = await getFirebaseUser();
  if (!user) return false;
  const db = getFirebaseFirestore();
  const q = query(collection(db, "push_subscriptions"), where("user_id", "==", user.uid));
  try {
    const snap = await getDocs(q);
    const active = snap.docs.some((d) => d.data()["endpoint"] === sub.endpoint && d.data()["enabled"] === true);
    setCachedDeviceState(user.uid, active ? sub.endpoint : null);
    return active;
  } catch {
    try {
      await user.getIdToken(true);
      const snap = await getDocs(q);
      const active = snap.docs.some((d) => d.data()["endpoint"] === sub.endpoint && d.data()["enabled"] === true);
      setCachedDeviceState(user.uid, active ? sub.endpoint : null);
      return active;
    } catch {
      return getCachedDeviceEndpoint(user.uid) === sub.endpoint;
    }
  }
}

export async function enableThisDevice(userId: string): Promise<void> {
  unlockNotificationAudio();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "blocked" : "dismissed");
  const reg = await navigator.serviceWorker.register(WORKER, { scope: "/" });
  await navigator.serviceWorker.ready;
  const { publicKey } = await getPushPublicKey();
  if (!publicKey) throw new Error("Notifications are not configured on this server yet.");
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options.applicationServerKey) {
    const existing = new Uint8Array(sub.options.applicationServerKey);
    const wanted = keyBytes(publicKey);
    if (existing.length !== wanted.length || existing.some((b, i) => b !== wanted[i])) { await sub.unsubscribe(); sub = null; }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) as unknown as BufferSource });
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.["p256dh"] || !json.keys?.["auth"]) throw new Error("Device did not return notification details.");
  const db = getFirebaseFirestore();
  await setDoc(
    doc(db, "push_subscriptions", subscriptionDocId(userId, json.endpoint)),
    {
      user_id: userId,
      endpoint: json.endpoint,
      p256dh: json.keys["p256dh"],
      auth: json.keys["auth"],
      user_agent: navigator.userAgent.slice(0, 500),
      enabled: true,
      last_active_at: new Date().toISOString(),
    },
    { merge: true },
  );
  setCachedDeviceState(userId, json.endpoint);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("push-status-changed"));
  }
}

/** Shows one local OS/browser notification per day per reminder tag when device permission is granted. */
export async function showLocalDeviceNotification(input: {
  title: string;
  body: string;
  url: string;
  tag: string;
}): Promise<boolean> {
  if (typeof window === "undefined" || typeof Notification === "undefined" || Notification.permission !== "granted") {
    return false;
  }
  const dedupKey = `${ALERT_DEDUP_PREFIX}${input.tag}`;
  try {
    if (localStorage.getItem(dedupKey)) return false;
    localStorage.setItem(dedupKey, new Date().toISOString());
  } catch {
    // Continue even if storage is restricted.
  }
  playNotificationSound();
  try {
    const reg = await findPushRegistration();
    if (reg) {
      await reg.showNotification(input.title, {
        body: input.body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: input.tag,
        renotify: true,
        silent: false,
        vibrate: [200, 100, 200],
        data: { url: input.url },
      } as NotificationOptions);
      return true;
    }
    new Notification(input.title, { body: input.body, icon: "/icon-192.png", tag: input.tag, silent: false });
    return true;
  } catch {
    return false;
  }
}

/** Removes this device's sign-up for the signed-in user. Safe to call when not signed up. */
export async function disableThisDevice(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const user = await getFirebaseUser().catch(() => null);
  if (user) setCachedDeviceState(user.uid, null);
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  if (user) {
    const db = getFirebaseFirestore();
    const snap = await getDocs(query(collection(db, "push_subscriptions"), where("user_id", "==", user.uid))).catch(() => null);
    if (snap) {
      const matching = snap.docs.filter((d) => d.data()["endpoint"] === sub.endpoint);
      await Promise.all(matching.map((d) => updateDoc(d.ref, { enabled: false }).catch(() => undefined)));
    }
  }
  await sub.unsubscribe().catch(() => undefined);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("push-status-changed"));
  }
}

/** Fire-and-forget push notification for app events. */
export function triggerPush(data: PushEventInput): void {
  void notifyPushEvent({ data }).catch(() => undefined);
}
