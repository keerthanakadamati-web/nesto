import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BellRing, X } from "lucide-react";

import { societyPath, useActiveSocietySlug } from "@/lib/society-url";

export type AutoReminderBannerItem = {
  id: string;
  title: string;
  detail: string;
  to: string;
};

const DISMISS_PREFIX = "sadan-reminder-dismissed:";
let latestBannerItems: AutoReminderBannerItem[] = [];

export function publishAutoReminderAlerts(items: AutoReminderBannerItem[]) {
  latestBannerItems = items;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auto-reminders-changed"));
  }
}

function isMaintenanceReminder(item: AutoReminderBannerItem): boolean {
  return (
    item.id.startsWith("rem-") ||
    item.id.startsWith("mr-") ||
    item.title.toLowerCase().includes("maintenance")
  );
}

export function ReminderAlert({
  embedded = false,
  hideMaintenance = false,
}: { embedded?: boolean; hideMaintenance?: boolean } = {}) {
  const activeSlug = useActiveSocietySlug();
  const [items, setItems] = useState<AutoReminderBannerItem[]>(latestBannerItems);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const sync = () => setItems([...latestBannerItems]);
    sync();
    window.addEventListener("auto-reminders-changed", sync);
    return () => window.removeEventListener("auto-reminders-changed", sync);
  }, []);

  useEffect(() => {
    if (!items.length || typeof window === "undefined") return;
    const nextDismissed = new Set<string>();
    for (const it of items) {
      try {
        if (localStorage.getItem(`${DISMISS_PREFIX}${it.id}`)) nextDismissed.add(it.id);
      } catch {
        // Ignore storage access errors.
      }
    }
    setDismissedIds(nextDismissed);
  }, [items]);

  const visible = items.filter(
    (it) => !dismissedIds.has(it.id) && !(hideMaintenance && isMaintenanceReminder(it)),
  );
  if (!visible.length) return null;

  function dismissAll() {
    const next = new Set(dismissedIds);
    for (const it of visible) {
      next.add(it.id);
      try {
        localStorage.setItem(`${DISMISS_PREFIX}${it.id}`, "1");
      } catch {
        // Ignore storage access errors.
      }
    }
    setDismissedIds(next);
  }

  const first = visible[0]!;
  const extraCount = visible.length > 1 ? ` (+${visible.length - 1} more)` : "";
  const isPay = first.to.includes("maintenance") || first.to.includes("house-tax");

  return (
    <div
      role="status"
      className={
        embedded
          ? "mx-3 mt-3 md:mx-0 md:mt-4"
          : "mx-auto w-full max-w-6xl px-3 pt-3 md:px-10 md:pt-4"
      }
    >
      <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 border-l-4 border-l-amber-400 bg-white px-3 py-2.5 shadow-sm">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <BellRing className="size-4" aria-hidden="true" />
        </div>
        <Link
          to={societyPath(first.to, activeSlug) as never}
          className="min-w-0 flex-1"
        >
          <p className="truncate text-xs font-bold text-[#13234a]">
            {first.title}
            {extraCount}
          </p>
          <p className="line-clamp-2 text-[11px] leading-snug text-slate-600">
            {first.detail}
          </p>
        </Link>
        <Link
          to={societyPath(first.to, activeSlug) as never}
          className="shrink-0 rounded-xl bg-[#13234a] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#193168]"
        >
          {isPay ? "Pay" : "View"}
        </Link>
        <button
          type="button"
          onClick={dismissAll}
          aria-label="Dismiss reminder alert for today"
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
