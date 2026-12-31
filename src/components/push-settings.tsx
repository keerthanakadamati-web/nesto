import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellOff, RefreshCw, Share } from "lucide-react";

import { Button } from "@/components/ui/button";
import { sendTestPush } from "@/lib/push.functions";
import {
  disableThisDevice,
  enableThisDevice,
  getCurrentPushSubscription,
  isThisDeviceEnabled,
  playNotificationSound,
  pushSupport,
  unlockNotificationAudio,
  type PushSupport,
} from "@/lib/push-client";

export function PushSettings({ userId }: { userId: string }) {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const actionInFlightRef = useRef(false);

  const recheckDevice = useCallback(async () => {
    if (actionInFlightRef.current) return pushSupport();
    const s = pushSupport();
    setSupport(s);
    if (s === "ready") {
      try {
        const active = await isThisDeviceEnabled();
        if (!actionInFlightRef.current) setEnabled(active);
      } catch {
        // Keep current toggle state if background recheck hits a transient network glitch.
      }
    } else if (!actionInFlightRef.current) {
      setEnabled(false);
    }
    return s;
  }, []);

  useEffect(() => {
    void recheckDevice();
    const onVisible = () => {
      if (actionInFlightRef.current) return;
      if (document.visibilityState === "visible") void recheckDevice();
    };
    const onStatusChanged = () => {
      if (!actionInFlightRef.current) void recheckDevice();
    };
    window.addEventListener("focus", onVisible);
    window.addEventListener("push-status-changed", onStatusChanged);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("push-status-changed", onStatusChanged);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [recheckDevice]);

  async function turnOn() {
    actionInFlightRef.current = true;
    setBusy(true); setMessage("");
    unlockNotificationAudio();
    try {
      await enableThisDevice(userId);
      setSupport("ready");
      setEnabled(true);
      playNotificationSound();
      setMessage("Notifications are on for this device.");
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      if (why === "blocked") { setSupport("blocked"); setMessage(""); }
      else if (why === "dismissed") setMessage("You did not allow notifications. Tap the button again to try.");
      else setMessage(why || "Could not turn on notifications. Please try again.");
    } finally {
      actionInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function retryAfterUnblock() {
    actionInFlightRef.current = true;
    setBusy(true); setMessage("");
    unlockNotificationAudio();
    try {
      const s = pushSupport();
      setSupport(s);
      if (s === "blocked") {
        setMessage("Notifications are still blocked in this browser. Allow them using the steps below, then tap Check & enable again.");
        return;
      }
      if (s === "ready") {
        await enableThisDevice(userId);
        setEnabled(true);
        playNotificationSound();
        setMessage("Notifications are on for this device.");
      }
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      setMessage(why && why !== "blocked" ? why : "Notifications are still blocked in browser settings.");
    } finally {
      actionInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function turnOff() {
    actionInFlightRef.current = true;
    setBusy(true); setMessage("");
    try { await disableThisDevice(); setEnabled(false); setMessage("Notifications are off for this device."); }
    catch { setMessage("Could not turn off notifications. Please try again."); }
    finally {
      actionInFlightRef.current = false;
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true); setMessage("");
    unlockNotificationAudio();
    try {
      const sub = await getCurrentPushSubscription();
      if (!sub) {
        setMessage("Notifications are not active on this device. Turn them off and on, then try again.");
        return;
      }
      const r = await sendTestPush({ data: sub });
      if (r.accepted > 0) playNotificationSound();
      setMessage(
        r.accepted > 0
          ? "Test sent. It should appear on your device with sound in a few seconds."
          : `The test could not be sent (${r.detail ?? `status ${r.status}`}). Turn notifications off and on, then try again.`,
      );
    } catch { setMessage("The test could not be sent. Please try again."); }
    finally { setBusy(false); }
  }

  return (
    <section className="mt-6 rounded-lg border border-border bg-card p-5" aria-labelledby="push-heading">
      <h2 id="push-heading" className="flex items-center gap-2 text-lg font-semibold"><Bell className="size-5" aria-hidden /> Notifications</h2>
      <p className="mt-1 text-sm text-muted-foreground">Get alerts on this phone or computer, even when SadanCloud is closed. Turn on each device you use.</p>

      {support === null && <p className="mt-3 text-sm text-muted-foreground">Checking this device…</p>}
      {support === "preview" && <p className="mt-3 text-sm">Open SadanCloud in its own browser tab or the installed app to turn on notifications.</p>}
      {support === "unsupported" && <p className="mt-3 text-sm">This browser cannot show notifications. Try Chrome on Android or a computer.</p>}
      {support === "blocked" && (
        <div className="mt-3 space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <p className="font-medium text-foreground">Notifications are currently blocked for SadanCloud in this browser.</p>
          <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
            <li>On Android Chrome, tap the <strong>site settings icon</strong> (just left of the address bar URL) → <strong>Permissions</strong> → <strong>Notifications</strong> → <strong>Allow</strong>.</li>
            <li>Make sure Chrome alerts are enabled in <strong>Phone Settings → Apps → Chrome → Notifications</strong>.</li>
            <li>Then tap <strong>Check &amp; enable notifications</strong> below.</li>
          </ol>
          <Button type="button" size="sm" disabled={busy} onClick={retryAfterUnblock}>
            <RefreshCw className="size-4" aria-hidden /> Check &amp; enable notifications
          </Button>
        </div>
      )}
      {support === "ios-install" && (
        <div className="mt-3 rounded-lg bg-muted p-3 text-sm">
          <p className="font-medium">On iPhone, add SadanCloud to your Home Screen first:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Open this page in Safari.</li>
            <li>Tap <Share className="inline size-4" aria-label="Share" /> Share, then <strong>Add to Home Screen</strong>.</li>
            <li>Open SadanCloud from your Home Screen and come back to this page.</li>
          </ol>
        </div>
      )}
      {support === "ready" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className={enabled ? "text-sm font-medium text-primary" : "text-sm text-muted-foreground"}>{enabled ? "On for this device" : "Off for this device"}</span>
          {enabled
            ? <Button variant="outline" disabled={busy} onClick={turnOff}><BellOff className="size-4" aria-hidden /> Turn off</Button>
            : <Button disabled={busy} onClick={turnOn}><Bell className="size-4" aria-hidden /> Turn on notifications</Button>}
          {enabled && <Button variant="outline" disabled={busy} onClick={test}>Send test notification</Button>}
        </div>
      )}
      {message && <p className="mt-3 text-sm" role="status">{message}</p>}
      <details className="mt-4 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">How to enable on Android &amp; iPhone</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li><strong>iPhone / iPad (iOS 16.4+):</strong> Open in <strong>Safari</strong>, tap Share → <strong>Add to Home Screen</strong>, then open the installed SadanCloud icon and tap <strong>Turn on notifications</strong>.</li>
          <li><strong>Android:</strong> Open in <strong>Chrome</strong>, tap <strong>Turn on notifications</strong> → <strong>Allow</strong>, and ensure Chrome notifications and sound are enabled in <strong>Android Settings → Apps → Chrome → Notifications</strong> (not set to Silent or Do Not Disturb).</li>
          <li><strong>Multiple devices:</strong> Sign in on each phone or computer and turn on notifications on that device.</li>
        </ul>
      </details>
    </section>
  );
}
