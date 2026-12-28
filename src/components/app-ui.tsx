import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { STATUS_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHero({
  eyebrow,
  title,
  subtitle,
  actions,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "rounded-3xl bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] p-4 text-white shadow-md sm:p-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-200">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-2xl">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-1 text-xs text-sky-100/85 sm:text-sm">
              {subtitle}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}

export function Tile({
  label,
  value,
  tone,
  subtitle,
  badge,
  progress,
}: {
  label: string;
  value: string;
  tone?: "sage" | "clay" | "neutral";
  subtitle?: ReactNode;
  badge?: ReactNode;
  progress?: { value: number; max: number };
}) {
  const pct =
    progress && progress.max > 0
      ? Math.max(0, Math.min(100, (progress.value / progress.max) * 100))
      : 0;
  return (
    <div className="group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-5">
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent to-transparent opacity-80",
          tone === "sage"
            ? "via-emerald-500"
            : tone === "clay"
              ? "via-amber-500"
              : tone === "neutral"
                ? "via-slate-300"
                : "via-sky-500",
        )}
      />
      <div className="flex min-h-6 items-start justify-between gap-2">
        <p className="flex items-start gap-2 text-[12.5px] font-semibold leading-5 text-slate-500">
          {tone ? (
            <span
              className={cn(
                "live-dot mt-1.5 shrink-0",
                tone === "sage"
                  ? "text-emerald-600"
                  : tone === "clay"
                    ? "text-amber-600"
                    : "text-slate-400",
              )}
              aria-hidden="true"
            />
          ) : null}
          {label}
        </p>
        {badge ? <div className="shrink-0">{badge}</div> : null}
      </div>
      <p
        className={cn(
          "mt-1.5 break-words font-display text-2xl font-extrabold leading-tight tracking-tight text-[#13234a] tabular-nums sm:text-3xl",
          tone === "sage" && "text-emerald-700",
          tone === "clay" && "text-amber-700",
        )}
      >
        {value}
      </p>
      {progress ? (
        <div
          className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100"
          role="progressbar"
          aria-valuenow={progress.value}
          aria-valuemin={0}
          aria-valuemax={progress.max}
          aria-label={label}
        >
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      ) : null}
      {subtitle ? (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">{subtitle}</p>
      ) : null}
    </div>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
      {children}
    </p>
  );
}

export function StatusPill({ status }: { status: string }) {
  const label = STATUS_LABEL[status] ?? status;
  return (
    <span
      className={cn(
        "inline-block rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700",
        ["paid", "confirmed", "approved"].includes(status) && "border-emerald-200 bg-emerald-50 text-emerald-700",
        ["partial", "pending", "submitted", "reviewed"].includes(status) && "border-sky-200 bg-sky-50 text-sky-700",
        ["outstanding", "overdue", "rejected"].includes(status) && "border-amber-200 bg-amber-50 text-amber-800",
      )}
    >
      {label}
    </span>
  );
}

export function PrimaryButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button
      {...rest}
      className={cn(
        "min-h-10 whitespace-normal rounded-xl bg-[#13234a] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#193168]",
        className,
      )}
    >
      {children}
    </Button>
  );
}

export function ClayButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button variant="secondary"
      {...rest}
      className={cn(
        "min-h-10 whitespace-normal rounded-xl px-4 py-2 text-sm font-semibold",
        className,
      )}
    >
      {children}
    </Button>
  );
}

export function QuietButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button variant="outline"
      {...rest}
      className={cn(
        "min-h-10 whitespace-normal rounded-xl border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50",
        className,
      )}
    >
      {children}
    </Button>
  );
}

export function Field({
  label,
  hint,
  ...rest
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <input
        {...rest}
        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
      />
      {hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const overlay = (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0f172a]/50 p-4 backdrop-blur-xs sm:items-center">
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-display text-xl font-bold tracking-tight text-[#13234a] sm:text-2xl">{title}</h3>
          <QuietButton onClick={onClose}>Close</QuietButton>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}

export function Notice({ tone, children }: { tone: "error" | "ok"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      className={cn(
        "rounded-xl border px-4 py-3 text-sm font-medium",
        tone === "error" && "border-rose-200 bg-rose-50 text-rose-700",
        tone === "ok" && "border-emerald-200 bg-emerald-50 text-emerald-800",
      )}
    >
      {children}
    </p>
  );
}
