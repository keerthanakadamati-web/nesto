import type { ReactNode } from "react";

import { STATUS_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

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
        "rise rounded-3xl bg-card p-6 shadow-card ring-1 ring-border md:p-8",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Tile({ label, value, tone }: { label: string; value: string; tone?: "sage" | "clay" }) {
  return (
    <div className="rise rounded-3xl bg-card p-5 shadow-tile ring-1 ring-border transition hover:-translate-y-0.5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p
        className={cn(
          "font-display text-4xl font-bold tracking-tight",
          tone === "sage" && "text-sage-deep",
          tone === "clay" && "text-clay-deep",
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
      {children}
    </p>
  );
}

export function StatusPill({ status }: { status: string }) {
  const label = STATUS_LABEL[status] ?? status;
  return (
    <span
      className={cn(
        "inline-block rounded-full px-3 py-1.5 text-xs font-semibold",
        status === "paid" && "bg-sage/30 text-sage-deep",
        status === "partial" && "bg-sage/20 text-sage-deep",
        status === "outstanding" && "bg-clay/20 text-clay-deep",
      )}
    >
      {label}
    </span>
  );
}

const buttonBase =
  "inline-flex items-center justify-center rounded-2xl font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed";

export function PrimaryButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={cn(
        buttonBase,
        "bg-primary px-6 py-4 text-base text-primary-foreground shadow-pill hover:-translate-y-0.5 hover:bg-primary/90 active:translate-y-0",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function ClayButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={cn(
        buttonBase,
        "bg-secondary px-6 py-4 text-base text-secondary-foreground shadow-pill hover:-translate-y-0.5 hover:bg-accent active:translate-y-0",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function QuietButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={cn(
        buttonBase,
        "bg-muted px-4 py-2.5 text-sm text-muted-foreground ring-1 ring-border hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  ...rest
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <input
        {...rest}
        className="mt-1.5 w-full rounded-2xl bg-muted px-4 py-3 text-base text-foreground ring-1 ring-input outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
      />
      {hint ? <span className="mt-1 block text-xs text-muted-foreground">{hint}</span> : null}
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
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-card p-6 shadow-card ring-1 ring-border">
        <div className="flex items-start justify-between gap-4">
          <h3 className="font-display text-2xl font-bold tracking-tight">{title}</h3>
          <QuietButton onClick={onClose}>Close</QuietButton>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}

export function Notice({ tone, children }: { tone: "error" | "ok"; children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      className={cn(
        "rounded-2xl px-4 py-3 text-sm",
        tone === "error" && "bg-destructive/10 text-destructive",
        tone === "ok" && "bg-sage/25 text-sage-deep",
      )}
    >
      {children}
    </p>
  );
}
