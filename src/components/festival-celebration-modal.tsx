import { useEffect } from "react";
import { X } from "lucide-react";
import type { ActiveFestivalTheme } from "@/lib/festival-theme";
import { formatSocietyName } from "@/lib/format";

export function FestivalCelebrationModal({
  festival,
  societyName,
  onClose,
}: {
  festival: ActiveFestivalTheme;
  societyName?: string | null;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const subtitle = societyName
    ? `SadanCloud & ${formatSocietyName(societyName)}`
    : "SadanCloud Platform Wishes";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={festival.title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-slate-200/80 bg-white text-center shadow-2xl">
        {/* Top festive ribbon */}
        <div
          className="relative px-5 pb-6 pt-5 text-white"
          style={{ background: festival.headerGradient }}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close festive greeting"
            className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          >
            <X className="size-4" />
          </button>
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-white/30 bg-white/20 text-4xl shadow-inner backdrop-blur-sm">
            {festival.emoji}
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-white/85">
            {subtitle}
          </p>
        </div>

        {/* Message body */}
        <div className="px-6 pb-6 pt-5">
          <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
            {festival.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {festival.message}
          </p>
          <button
            type="button"
            onClick={onClose}
            style={{ background: festival.headerGradient }}
            className="mt-5 w-full rounded-xl px-4 py-3 text-sm font-bold text-white shadow-md transition hover:opacity-95 active:scale-[0.98]"
          >
            Continue to Home →
          </button>
        </div>
      </div>
    </div>
  );
}
