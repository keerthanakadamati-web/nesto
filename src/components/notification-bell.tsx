import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  BellRing,
  CheckCheck,
  FileSpreadsheet,
  HandCoins,
  Megaphone,
  MessageSquare,
  Vote,
  Wrench,
  X,
} from "lucide-react";
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where, type Query } from "firebase/firestore";

import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { safeLocalGet, safeLocalSet } from "@/lib/safe-storage";
import { fetchUserRole, loadTreasurerUserIds, useSessionRole } from "@/lib/session";
import { canConfirmPayments, canDecidePayment, isCommittee, type Role } from "@/lib/permissions";
import { belongsToSociety } from "@/lib/society-scope";
import { loadSocietyDocs } from "@/lib/society-db";
import { loadBillingConfiguration, loadSocietySettings } from "@/lib/configuration";
import { getStoredPortalMode, isValidOwnerPin } from "@/lib/portal-mode";
import { canViewerSeeAnnouncement, isAnnouncementVisibleSince, isElectedMember } from "@/components/announcements-ui";
import { maintenanceStatement } from "@/lib/maintenance";
import { evaluateHouseTaxReminder, normalizePaidCycles } from "@/lib/house-tax";
import { evaluateMaintenanceReminderWindow } from "@/lib/reminder-window";
import { monthName } from "@/lib/format";
import {
  disableThisDevice,
  enableThisDevice,
  isThisDeviceEnabled,
  playNotificationSound,
  pushSupport,
  showLocalDeviceNotification,
  triggerPush,
  unlockNotificationAudio,
  type PushSupport,
} from "@/lib/push-client";
import { publishAutoReminderAlerts, type AutoReminderBannerItem } from "@/components/reminder-alert";
import { Button } from "@/components/ui/button";
import { societyPath, useActiveSocietySlug } from "@/lib/society-url";
import { loadSocietyFinancialReports, loadSocietyHasSecretary, reportNeedsUserAction } from "@/lib/financial-reports";
import { reportPeriodLabel } from "@/lib/report-downloads";

type Item = { id: string; title: string; detail: string; at: string; to: string };

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

async function safeDocs(q: Query) {
  try {
    return (await getDocs(q)).docs;
  } catch {
    return [];
  }
}

async function loadItems(
  role: Parameters<typeof isCommittee>[0],
  userId: string,
  societyId?: string | null,
  joinedDate?: string | null,
): Promise<Item[]> {
  const items: Item[] = [];
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const db = getFirebaseFirestore();
  if (role === "admin") {
    const supDocs = await safeDocs(query(collection(db, "support_tickets"), where("status", "==", "open"), limit(20)));
    supDocs.forEach((d) => {
      const t = d.data();
      const socLabel = typeof t["society_name"] === "string" && t["society_name"].trim() ? `${t["society_name"].trim()} · ` : "";
      items.push({
        id: `sup-${d.id}`,
        title: "New technical support request",
        detail: `${socLabel}${String(t["category"] ?? "")}`,
        at: String(t["created_at"] ?? ""),
        to: "/support",
      });
    });
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25);
  }

  const scopeSoc = societyId;
  if (!scopeSoc) return items;

  const [annDocs, pollDocs, cmpDocs, msgDocs, elected] = await Promise.all([
    loadSocietyDocs("announcements", scopeSoc).catch(() => []),
    loadSocietyDocs("society_polls", scopeSoc).catch(() => []),
    loadSocietyDocs("complaints", scopeSoc).catch(() => []),
    userId ? safeDocs(query(collection(db, "resident_messages"), where("recipient_user_id", "==", userId), limit(15))) : Promise.resolve([]),
    !isCommittee(role) ? isElectedMember(userId, scopeSoc) : Promise.resolve(false),
  ]);

  msgDocs.forEach((d) => {
    const m = d.data();
    const at = String(m["sent_at"] ?? "");
    if (at >= since) {
      const title = String(m["title"] ?? "Committee reminder");
      const isHouseTaxMsg = /house tax/i.test(title);
      items.push({
        id: `msg-${d.id}`,
        title,
        detail: String(m["body"] ?? ""),
        at,
        to: isHouseTaxMsg ? (isCommittee(role) ? "/my-maintenance" : "/my-flat") : "/my-maintenance",
      });
    }
  });

  annDocs.forEach((d) => {
    const a = d.data();
    if (!a["published"]) return;
    if (!belongsToSociety(a["society_id"], scopeSoc)) return;
    if (!canViewerSeeAnnouncement(a["audience"], { isCommittee: isCommittee(role), isElected: elected })) return;
    if (!isCommittee(role) && !isAnnouncementVisibleSince({ created_at: a["created_at"], event_date: a["event_date"] }, joinedDate)) return;
    const at = String(a["created_at"] ?? "");
    if (at >= since) {
      items.push({
        id: `ann-${d.id}`,
        title: a["audience"] === "committee" ? "Committee notice" : "New announcement",
        detail: String(a["title"] ?? ""),
        at,
        to: "/announcements",
        ...(typeof a["audience"] === "string" ? { audience: a["audience"] } : {}),
      } as Item);
    }
  });

  pollDocs.forEach((d) => {
    const p = d.data();
    if (p["status"] !== "active") return;
    if (!belongsToSociety(p["society_id"], scopeSoc)) return;
    const at = String(p["created_at"] ?? "");
    const expires = typeof p["expires_at"] === "string" ? p["expires_at"] : null;
    if (at >= since && (!expires || new Date(expires) > new Date())) {
      items.push({ id: `poll-${d.id}`, title: "New poll — please vote", detail: String(p["title"] ?? ""), at, to: "/polls" });
    }
  });

  cmpDocs.forEach((d) => {
    const c = d.data();
    if (!belongsToSociety(c["society_id"], scopeSoc)) return;
    const at = String(c["updated_at"] ?? "");
    if (at >= since) {
      const reopened = Boolean(c["reopen_requested"]);
      items.push({
        id: `cmp-${d.id}-${at}`,
        title: reopened ? "Complaint: reopening requested" : `Complaint: ${String(c["status"] ?? "").replace(/_/g, " ")}`,
        detail: String(c["title"] ?? ""),
        at,
        to: "/complaints",
      });
    }
  });

  if (role === "president" || role === "secretary") {
    const regDocs = await safeDocs(query(collection(db, "flat_registrations"), where("society_id", "==", scopeSoc)));
    regDocs.forEach((d) => {
      const r = d.data();
      if (r["status"] !== "pending") return;
      if (!belongsToSociety(r["society_id"], scopeSoc)) return;
      items.push({
        id: `reg-${d.id}`,
        title: "New self-onboarding submission",
        detail: `Flat ${String(r["flat_number"] ?? "—")} · ${String(r["owner_name"] ?? "Resident")}`,
        at: String(r["created_at"] ?? ""),
        to: "/approvals",
      });
    });
  }

  if (isCommittee(role)) {
    const canSeePaymentAlerts = canConfirmPayments(role) || role === "president";
    const [allPropDocs, allPayDocs, payFlatDocs, treasurerIds, repList, hasSecretary] = await Promise.all([
      loadSocietyDocs("change_proposals", scopeSoc).catch(() => []),
      loadSocietyDocs("payments", scopeSoc).catch(() => []),
      canSeePaymentAlerts
        ? loadSocietyDocs("flats", scopeSoc).catch(() => [])
        : Promise.resolve([]),
      canSeePaymentAlerts ? loadTreasurerUserIds(scopeSoc) : Promise.resolve(new Set<string>()),
      loadSocietyFinancialReports(scopeSoc).catch(() => []),
      role === "president" || role === "secretary" ? loadSocietyHasSecretary(scopeSoc) : Promise.resolve(false),
    ]);
    const flatOwners: Record<string, string | null> = {};
    const flatTenants: Record<string, string | null> = {};
    payFlatDocs.forEach((f) => {
      const fd = f.data();
      flatOwners[f.id] = typeof fd["resident_user_id"] === "string" ? fd["resident_user_id"] : null;
      flatTenants[f.id] = typeof fd["tenant_user_id"] === "string" ? fd["tenant_user_id"] : null;
    });
    const propDocs = role === "treasurer" ? [] : allPropDocs.filter((d) => d.data()["status"] === "pending");
    const myPropDocs = role === "secretary" || role === "treasurer"
      ? allPropDocs.filter((d) => String(d.data()["submitted_by"] ?? "") === userId)
      : [];
    const pendDocs = allPayDocs.filter((d) => d.data()["status"] === "pending");
    propDocs.forEach((d) => {
      const p = d.data();
      if (!belongsToSociety(p["society_id"], scopeSoc)) return;
      if (String(p["submitted_by"] ?? "") === userId) return;
      const mod = String(p["module"] ?? "");
      if (role === "secretary" && mod !== "expenses" && mod !== "recurring_entries" && mod !== "complaints") return;
      items.push({
        id: `prop-${d.id}`,
        title: "Waiting for approval",
        detail: `${String(p["action"] ?? "")} in ${mod.replace(/_/g, " ")}`,
        at: String(p["submitted_at"] ?? ""),
        to: "/approvals",
      });
    });
    myPropDocs.forEach((d) => {
      const p = d.data();
      const status = String(p["status"] ?? "");
      if (status !== "approved" && status !== "rejected") return;
      const at = String(p["reviewed_at"] ?? p["submitted_at"] ?? "");
      if (at < since) return;
      items.push({
        id: `prop-done-${d.id}-${status}`,
        title: `Request ${status}`,
        detail: `Your ${String(p["action"] ?? "")} in ${String(p["module"] ?? "").replace(/_/g, " ")} was ${status}`,
        at,
        to: "/approvals",
      });
    });
    pendDocs.forEach((d) => {
      if (!canConfirmPayments(role) && role !== "president") return;
      const p = d.data();
      if (!belongsToSociety(p["society_id"], scopeSoc)) return;
      const payFlatId = String(p["flat_id"] ?? "");
      if (
        !canDecidePayment(
          role,
          {
            recorded_by: typeof p["recorded_by"] === "string" ? p["recorded_by"] : null,
            flat_owner_user_id: flatOwners[payFlatId] ?? null,
            flat_tenant_user_id: flatTenants[payFlatId] ?? null,
            requires_president_approval: p["requires_president_approval"] === true,
          },
          userId,
          treasurerIds,
        )
      ) {
        return;
      }
      items.push({
        id: `pay-${d.id}`,
        title: role === "president" ? "Treasurer payment to approve" : "Payment to confirm",
        detail: `${rupees(Number(p["amount"] ?? 0))} waiting for ${role === "president" ? "President approval" : "confirmation"}`,
        at: String(p["created_at"] ?? ""),
        to: role === "president" ? "/approvals" : "/payments",
      });
    });
    repList.forEach((r) => {
      if (reportNeedsUserAction(r, role, userId, hasSecretary)) {
        items.push({
          id: `rep-${r.id}`,
          title: "Financial report to review",
          detail: `${reportPeriodLabel(r)} report waiting for ${role === "president" ? "review / approval" : "your review"}`,
          at: String(r.submitted_at ?? r.generated_at ?? ""),
          to: "/approvals",
        });
      } else if (
        role === "treasurer" &&
        userId &&
        r.prepared_by === userId &&
        (r.status === "approved" || r.status === "rejected")
      ) {
        const at = String(r.approved_at ?? r.submitted_at ?? r.generated_at ?? "");
        if (at >= since) {
          items.push({
            id: `rep-done-${r.id}-${r.status}`,
            title: `Report ${r.status}`,
            detail: `${reportPeriodLabel(r)} financial report was ${r.status}`,
            at,
            to: "/dashboard",
          });
        }
      }
    });
  }

  let tenantOnly = false;
  const bannerAlerts: AutoReminderBannerItem[] = [];
  if (userId) {
    const [societyFlatDocs, ownerRootDocs, tenantRootDocs, societyPayDocs, loadedSettings, config] = await Promise.all([
      loadSocietyDocs("flats", scopeSoc).catch(() => []),
      safeDocs(query(collection(db, "flats"), where("resident_user_id", "==", userId))),
      safeDocs(query(collection(db, "flats"), where("tenant_user_id", "==", userId))),
      loadSocietyDocs("payments", scopeSoc).catch(() => []),
      loadSocietySettings(scopeSoc).catch(() => null),
      loadBillingConfiguration(scopeSoc).catch(() => ({ rates: [], bills: [] })),
    ]);
    const ownerById = new Map<string, { id: string; data: () => Record<string, unknown> }>();
    const tenantById = new Map<string, { id: string; data: () => Record<string, unknown> }>();
    for (const d of [...societyFlatDocs, ...ownerRootDocs]) {
      if (d.data()["resident_user_id"] === userId) ownerById.set(d.id, d);
    }
    for (const d of [...societyFlatDocs, ...tenantRootDocs]) {
      if (d.data()["tenant_user_id"] === userId) tenantById.set(d.id, d);
    }
    const ownerDocs = Array.from(ownerById.values());
    const tenantDocs = Array.from(tenantById.values());
    const payDocs = societyPayDocs;
    const isTenantAccount = ownerDocs.length === 0 && tenantDocs.length > 0;
    const myFlatDocs = isTenantAccount ? tenantDocs : ownerDocs;
    const hasRented = myFlatDocs.some((d) => d.data()["occupancy"] === "rented");
    const hasPin = myFlatDocs.some((d) => typeof d.data()["owner_pin"] === "string" && isValidOwnerPin(String(d.data()["owner_pin"])));
    if (isTenantAccount || (role === "resident" && hasRented && hasPin && (getStoredPortalMode(userId) ?? "tenant") === "tenant")) {
      tenantOnly = true;
    }
    if (tenantOnly) {
      for (let idx = items.length - 1; idx >= 0; idx--) {
        const it = items[idx]! as Item & { audience?: string };
        if (
          it.id.startsWith("poll-")
          || it.id.startsWith("cmp-")
          || (it.id.startsWith("ann-") && it.audience && it.audience !== "all")
          || (it.id.startsWith("msg-") && /house tax/i.test(it.title))
        ) {
          items.splice(idx, 1);
        }
      }
    }
    const settingsSnap = loadedSettings ? { exists: () => true, data: () => loadedSettings as Record<string, unknown> } : null;
    const myFlatIds = new Set(myFlatDocs.map((f) => f.id));
    const myPayments: Parameters<typeof maintenanceStatement>[1] = [];
    payDocs.forEach((d) => {
      const p = d.data();
      const flatId = String(p["flat_id"] ?? "");
      if (!myFlatIds.has(flatId)) return;
      const status = String(p["status"] ?? "pending");
      myPayments.push({
        flat_id: flatId,
        amount: Number(p["amount"] ?? 0),
        status,
        paid_on: String(p["paid_on"] ?? ""),
      });
      const at = String(p["updated_at"] ?? p["created_at"] ?? "");
      if (at >= since && (status === "confirmed" || status === "rejected")) {
        items.push({
          id: `pay-${d.id}-${status}`,
          title: status === "confirmed" ? "Payment received" : "Payment not accepted",
          detail: status === "confirmed"
            ? `${rupees(Number(p["amount"] ?? 0))} · Receipt ${String(p["receipt_no"] ?? "")}`
            : `${rupees(Number(p["amount"] ?? 0))} was marked not received`,
          at,
          to: "/my-payments",
        });
      }
    });

    const settingsData = settingsSnap?.exists() ? settingsSnap.data() : null;
    const remWin = evaluateMaintenanceReminderWindow(settingsData);
    const { today, month, reminderTime } = remWin;
    const stableAt = `${today}T${reminderTime}:00`;
    if (remWin.isActive) {
      for (const f of myFlatDocs) {
        const fd = f.data();
        const flatNumber = String(fd["flat_number"] ?? "");
        const flat: Parameters<typeof maintenanceStatement>[0] = {
          id: f.id,
          billing_start: typeof fd["billing_start"] === "string" && fd["billing_start"] ? fd["billing_start"] : `${month}-01`,
        };
        const stmt = maintenanceStatement(flat, myPayments, month, config.rates, config.bills);
        if (stmt.outstanding > 0) {
          const detail = `Flat ${flatNumber || "—"} · ${rupees(stmt.outstanding)} due for ${monthName(month)}`;
          const remId = `rem-${f.id}-${month}-${today}`;
          items.push({
            id: remId,
            title: "Maintenance reminder",
            detail,
            at: stableAt,
            to: "/my-maintenance",
          });
          bannerAlerts.push({ id: remId, title: "Maintenance reminder", detail, to: "/my-maintenance" });
          triggerPush({
            eventType: "maintenance_reminder",
            eventId: `${f.id}-${today}`,
            societyId: scopeSoc,
            title: "Maintenance reminder",
            body: detail,
          });
          void showLocalDeviceNotification({
            title: "Maintenance reminder",
            body: detail,
            url: "/my-maintenance",
            tag: `maintenance_reminder-${f.id}-${today}`,
          });
        }
      }
    }

    if (!tenantOnly) {
      for (const f of myFlatDocs) {
        const fd = f.data();
        const flatNumber = String(fd["flat_number"] ?? "");
        const ht = evaluateHouseTaxReminder(
          {
            id: f.id,
            flat_number: flatNumber,
            house_tax_number: typeof fd["house_tax_number"] === "string" ? fd["house_tax_number"] : null,
            house_tax_cycle: typeof fd["house_tax_cycle"] === "string" ? fd["house_tax_cycle"] : null,
            house_tax_amount: typeof fd["house_tax_amount"] === "number" ? fd["house_tax_amount"] : null,
            house_tax_due_date: typeof fd["house_tax_due_date"] === "string" ? fd["house_tax_due_date"] : null,
            house_tax_remind_days: typeof fd["house_tax_remind_days"] === "number" ? fd["house_tax_remind_days"] : null,
            house_tax_paid_cycles: normalizePaidCycles(fd["house_tax_paid_cycles"]),
          },
          today,
        );
        if (ht.shouldRemind) {
          const when =
            ht.state === "overdue"
              ? `overdue by ${Math.abs(ht.daysLeft)} day${Math.abs(ht.daysLeft) === 1 ? "" : "s"}`
              : ht.daysLeft === 0
                ? "due today"
                : `due in ${ht.daysLeft} day${ht.daysLeft === 1 ? "" : "s"}`;
          const detail = `Flat ${flatNumber || "—"} · ${ht.periodLabel} (${when})`;
          const htId = `ht-${f.id}-${ht.periodKey}-${today}`;
          const dest = "/house-tax";
          items.push({
            id: htId,
            title: "House tax reminder",
            detail,
            at: stableAt,
            to: dest,
          });
          triggerPush({
            eventType: "house_tax_reminder",
            eventId: `${f.id}-${ht.periodKey}-${today}`,
            societyId: scopeSoc,
            title: "House tax reminder",
            body: detail,
          });
          void showLocalDeviceNotification({
            title: "House tax reminder",
            body: detail,
            url: dest,
            tag: `house_tax_reminder-${f.id}-${ht.periodKey}-${today}`,
          });
        }
      }
    }
  }
  publishAutoReminderAlerts(bannerAlerts);

  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 25);
}

const sharedNotifCache = new Map<string, { at: number; promise: Promise<Item[]> }>();

function loadItemsCached(role: Role, userId: string, scopeSoc: string, force = false, joinedDate?: string | null): Promise<Item[]> {
  const k = `${userId}:${role ?? ""}:${scopeSoc}:${joinedDate ?? ""}`;
  const hit = sharedNotifCache.get(k);
  if (!force && hit && Date.now() - hit.at < 30_000) return hit.promise;
  const promise = loadItems(role, userId, scopeSoc, joinedDate);
  sharedNotifCache.set(k, { at: Date.now(), promise });
  promise.catch(() => { sharedNotifCache.delete(k); });
  return promise;
}

function notifCategory(to: string, title: string) {
  if (to === "/complaints") {
    return { Icon: MessageSquare, iconClass: "bg-orange-500 text-white", activeCard: "border-orange-200 bg-orange-50/45" };
  }
  if (to === "/announcements") {
    return { Icon: Megaphone, iconClass: "bg-sky-600 text-white", activeCard: "border-sky-200 bg-sky-50/45" };
  }
  if (to === "/polls") {
    return { Icon: Vote, iconClass: "bg-cyan-600 text-white", activeCard: "border-cyan-200 bg-cyan-50/45" };
  }
  if (to === "/my-maintenance" || to === "/my-flat" || to === "/house-tax" || /maintenance|house tax|payment/i.test(title)) {
    return { Icon: HandCoins, iconClass: "bg-emerald-600 text-white", activeCard: "border-emerald-200 bg-emerald-50/45" };
  }
  if (to === "/approvals" || to === "/reports" || to === "/payments" || to === "/fund") {
    return { Icon: FileSpreadsheet, iconClass: "bg-[#13234a] text-white", activeCard: "border-sky-200 bg-sky-50/55" };
  }
  return { Icon: Wrench, iconClass: "bg-indigo-600 text-white", activeCard: "border-indigo-200 bg-indigo-50/40" };
}

export function NotificationBell({ className }: { className?: string }) {
  const { role, userId, loading, joinedDate } = useSessionRole();
  const activeSlug = useActiveSocietySlug();
  const [items, setItems] = useState<Item[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const key = `nl-read-${userId}`;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"unread" | "all">("all");
  const [devicePushSupport, setDevicePushSupport] = useState<PushSupport | null>(null);
  const [devicePushEnabled, setDevicePushEnabled] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushEnableMsg, setPushEnableMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const seenUnreadIdsRef = useRef<Set<string> | null>(null);
  const slugRef = useRef(activeSlug);
  slugRef.current = activeSlug;

  useEffect(() => {
    if (loading || !userId) return;
    let active = true;
    const syncPush = () => {
      const support = pushSupport();
      if (!active) return;
      setDevicePushSupport(support);
      if (support === "ready") {
        void isThisDeviceEnabled()
          .then((enabled) => {
            if (active) setDevicePushEnabled(enabled);
          })
          .catch(() => {});
      } else {
        setDevicePushEnabled(false);
      }
    };
    syncPush();
    const onVisible = () => {
      if (document.visibilityState === "visible") syncPush();
    };
    window.addEventListener("push-status-changed", syncPush);
    window.addEventListener("focus", syncPush);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.removeEventListener("push-status-changed", syncPush);
      window.removeEventListener("focus", syncPush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loading, userId, open]);

  async function enableAllNotifications() {
    if (!userId) return;
    setEnablingPush(true);
    setPushEnableMsg(null);
    unlockNotificationAudio();
    try {
      const support = pushSupport();
      setDevicePushSupport(support);
      if (support === "blocked") {
        setPushEnableMsg({
          tone: "warn",
          text: "Blocked in browser settings. Tap the lock/tune icon in your browser bar → Permissions → Notifications → Allow, then tap Check & enable.",
        });
        return;
      }
      await enableThisDevice(userId);
      setDevicePushSupport("ready");
      setDevicePushEnabled(true);
      playNotificationSound();
      setPushEnableMsg({
        tone: "ok",
        text: "All alerts ON — SADANCHAT messages, notices, bills, complaints & approvals.",
      });
    } catch (e) {
      const nextSupport = pushSupport();
      setDevicePushSupport(nextSupport);
      const why = e instanceof Error ? e.message : "";
      if (why === "blocked" || nextSupport === "blocked") {
        setPushEnableMsg({
          tone: "warn",
          text: "Blocked in browser settings. Tap the lock/tune icon in your browser bar → Permissions → Notifications → Allow.",
        });
      } else if (why === "dismissed") {
        setPushEnableMsg({
          tone: "warn",
          text: "Tap Allow when your browser asks so SADANCHAT & society alerts can arrive.",
        });
      } else {
        setPushEnableMsg({
          tone: "warn",
          text: why || "Could not turn on alerts. Please try again.",
        });
      }
    } finally {
      setEnablingPush(false);
    }
  }

  async function disableAllNotifications() {
    setEnablingPush(true);
    setPushEnableMsg(null);
    try {
      await disableThisDevice();
      setDevicePushEnabled(false);
      setPushEnableMsg({
        tone: "warn",
        text: "Device push alerts paused. Tap Enable All anytime to turn chats & updates back on.",
      });
    } catch {
      setPushEnableMsg({ tone: "warn", text: "Could not pause alerts right now." });
    } finally {
      setEnablingPush(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        box.current &&
        !box.current.contains(target) &&
        (!portalRef.current || !portalRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  useEffect(() => {
    if (loading || !userId) return;
    let initialRead: string[] = [];
    try { initialRead = JSON.parse(safeLocalGet(key) ?? "[]"); } catch { initialRead = []; }
    setRead(initialRead);
    let active = true;
    const refresh = async (force = false) => {
      const { societyId } = await fetchUserRole(userId);
      const list = await loadItemsCached(role, userId, societyId ?? "s1", force, joinedDate);
      if (!active) return;
      const readSet = new Set(initialRead);
      try {
        for (const id of JSON.parse(safeLocalGet(key) ?? "[]") as string[]) readSet.add(id);
      } catch {
        // Ignore storage errors.
      }
      const unreadItems = list.filter((i) => !readSet.has(i.id));
      const unreadIds = unreadItems.map((i) => i.id);
      const newlyArrived = seenUnreadIdsRef.current !== null
        ? unreadItems.filter((i) => !seenUnreadIdsRef.current!.has(i.id))
        : [];
      if (newlyArrived.length > 0) {
        playNotificationSound();
        for (const item of newlyArrived.slice(0, 2)) {
          void showLocalDeviceNotification({
            title: item.title,
            body: item.detail,
            url: societyPath(item.to, slugRef.current),
            tag: item.id,
          });
        }
      }
      seenUnreadIdsRef.current = new Set(unreadIds);
      setItems(list);
    };
    const onChanged = () => { void refresh(true); };
    const initialTimer = window.setTimeout(() => { void refresh(false); }, 350);
    const timer = window.setInterval(() => { void refresh(true); }, 60000);
    window.addEventListener("registrations-changed", onChanged);
    window.addEventListener("approvals-changed", onChanged);
    window.addEventListener("complaints-changed", onChanged);
    window.addEventListener("reminders-settings-changed", onChanged);
    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
      window.removeEventListener("registrations-changed", onChanged);
      window.removeEventListener("approvals-changed", onChanged);
      window.removeEventListener("complaints-changed", onChanged);
      window.removeEventListener("reminders-settings-changed", onChanged);
    };
  }, [loading, userId, role, key]);

  const save = (ids: string[]) => { const next = Array.from(new Set([...read, ...ids])).slice(-300); setRead(next); safeLocalSet(key, JSON.stringify(next)); };
  const unread = items.filter((i) => !read.includes(i.id)).length;
  const shownItems = tab === "unread" ? items.filter((i) => !read.includes(i.id)) : items;
  if (!userId) return null;

  return (
    <div ref={box} className="relative">
        <Button
          aria-expanded={open}
          onClick={() => {
            unlockNotificationAudio();
            setOpen((v) => {
              const next = !v;
              if (next) setTab(unread > 0 ? "unread" : "all");
              return next;
            });
          }}
          variant="ghost"
          size="icon"
          className={`relative ${className ?? ""}`}
          aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        >
          <Bell className="size-5" />
          {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-bold text-destructive-foreground">{unread > 9 ? "9+" : unread}</span>}
        </Button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 backdrop-blur-[1px] sm:items-center sm:p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div
                ref={portalRef}
                role="dialog"
                aria-label="Notifications panel"
                className="w-full max-w-md overflow-hidden rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:rounded-3xl"
              >
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                  <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
                </div>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div>
                    <p className="text-base font-extrabold text-[#13234a]">Notifications</p>
                    <p className="text-xs text-slate-500">
                      {unread > 0 ? `${unread} unread ${unread === 1 ? "update" : "updates"}` : "All caught up"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {unread > 0 && (
                      <button
                        type="button"
                        onClick={() => save(items.map((i) => i.id))}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-[#13234a] transition hover:bg-slate-200"
                      >
                        <CheckCheck className="size-3.5" />
                        Mark all read
                      </button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setOpen(false)}
                      aria-label="Close notifications"
                      className="size-8 rounded-full text-slate-500 hover:bg-slate-100"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </div>

                {/* Unread / All filter tabs */}
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setTab("unread")}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                      tab === "unread"
                        ? "bg-[#13234a] text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Unread ({unread})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("all")}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                      tab === "all"
                        ? "bg-[#13234a] text-white shadow-xs"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    All ({items.length})
                  </button>
                </div>

                {devicePushSupport === "ready" && !devicePushEnabled ? (
                  <div className="border-b border-sky-100 bg-sky-50/90 px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="font-extrabold text-[#13234a]">Turn on all alerts (1 tap)</p>
                        <p className="text-[11px] text-slate-600">
                          SADANCHAT messages, notices, bills, complaints &amp; approvals
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={enablingPush}
                        onClick={() => void enableAllNotifications()}
                        className="h-8 shrink-0 rounded-full bg-[#13234a] px-3 text-xs font-bold text-white hover:bg-[#1a3166]"
                      >
                        <BellRing className="mr-1 size-3.5" />
                        {enablingPush ? "Turning on…" : "Enable All"}
                      </Button>
                    </div>
                    {pushEnableMsg ? (
                      <p className={`mt-1.5 font-medium ${pushEnableMsg.tone === "ok" ? "text-emerald-700" : "text-amber-900"}`}>
                        {pushEnableMsg.text}
                      </p>
                    ) : null}
                  </div>
                ) : devicePushSupport === "ready" && devicePushEnabled ? (
                  <div className="border-b border-emerald-100 bg-emerald-50/80 px-4 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
                        <BellRing className="size-3.5 shrink-0 text-emerald-700" />
                        All alerts ON · SADANCHAT, bills, notices &amp; approvals
                      </span>
                      <button
                        type="button"
                        disabled={enablingPush}
                        onClick={() => void disableAllNotifications()}
                        className="shrink-0 text-[11px] font-semibold text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
                      >
                        {enablingPush ? "…" : "Turn off"}
                      </button>
                    </div>
                    {pushEnableMsg ? (
                      <p className={`mt-1 font-medium ${pushEnableMsg.tone === "ok" ? "text-emerald-700" : "text-amber-900"}`}>
                        {pushEnableMsg.text}
                      </p>
                    ) : null}
                  </div>
                ) : devicePushSupport === "blocked" ? (
                  <div className="border-b border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-950">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">Notifications blocked in Chrome</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={enablingPush}
                        onClick={() => void enableAllNotifications()}
                        className="h-7 shrink-0 rounded-full border-amber-300 bg-white px-2.5 text-[11px] font-bold text-amber-950"
                      >
                        Check &amp; enable
                      </Button>
                    </div>
                    <p className="mt-1 text-[11px] text-amber-900">
                      {pushEnableMsg?.text ??
                        "Tap the lock/tune icon in your browser address bar → Permissions → Notifications → Allow to get SADANCHAT & society alerts."}
                    </p>
                  </div>
                ) : devicePushSupport === "ios-install" ? (
                  <div className="border-b border-slate-100 bg-sky-50/75 px-4 py-2 text-[11px] font-medium text-slate-700">
                    Add SadanCloud to your Home Screen to turn on SADANCHAT &amp; society alerts.
                  </div>
                ) : pushEnableMsg ? (
                  <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-700">
                    {pushEnableMsg.text}
                  </div>
                ) : null}

                <div className="max-h-[60vh] space-y-2 overflow-y-auto p-3">
                  {shownItems.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500">
                      {tab === "unread" && items.length > 0
                        ? "No unread notifications — switch to All to view recent updates."
                        : "No notifications yet."}
                    </p>
                  ) : null}
                  {shownItems.map((i) => {
                    const isNew = !read.includes(i.id);
                    const { Icon, iconClass, activeCard } = notifCategory(i.to, i.title);
                    return (
                      <Link
                        key={i.id}
                        to={societyPath(i.to, activeSlug) as never}
                        onClick={() => {
                          save([i.id]);
                          setOpen(false);
                        }}
                        className={`flex items-start gap-3 rounded-2xl border p-3 text-sm transition hover:shadow-xs ${
                          isNew ? activeCard : "border-slate-200/80 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`flex size-9 shrink-0 items-center justify-center rounded-xl shadow-xs ${iconClass}`}
                          aria-hidden="true"
                        >
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="flex min-w-0 items-center gap-1.5 font-bold leading-snug text-slate-900">
                              {isNew && <span className="size-2 shrink-0 rounded-full bg-[#13234a]" />}
                              <span className="truncate">{i.title}</span>
                            </p>
                            <span className="shrink-0 text-[11px] font-medium text-slate-400">
                              {new Date(i.at).toLocaleString("en-IN", { day: "2-digit", month: "short" })}
                            </span>
                          </div>
                          {i.detail ? <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-600">{i.detail}</p> : null}
                          <p className="mt-1 text-[10.5px] text-slate-400">
                            {new Date(i.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
