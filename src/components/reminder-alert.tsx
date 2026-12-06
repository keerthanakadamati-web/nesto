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

export function ReminderAlert() {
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

  const visible = items.filter((it) => !dismissedIds.has(it.id));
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
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/15 px-4 py-2.5 text-sm text-foreground"
    >
      <Link
        to={societyPath(first.to, activeSlug) as never}
        className="flex min-w-0 flex-1 items-center gap-2.5 hover:underline"
      >
        <BellRing className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
        <span className="truncate font-medium">
          {first.title}: {first.detail}
          {visible.length > 1 ? ` (+${visible.length - 1} more)` : ""}
        </span>
      </Link>
      <button
        type="button"
        onClick={dismissAll}
        aria-label="Dismiss reminder alert for today"
        className="rounded p-1 text-muted-foreground hover:bg-black/5 hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
