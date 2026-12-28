import { cn } from "@/lib/utils";

/** House + cloud icon mark for SadanCloud. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/sadancloud-mark.png?v=4"
      alt="SadanCloud"
      className={cn("h-7 max-h-full max-w-full w-auto shrink-0 object-contain", className)}
    />
  );
}

/** Full HD SadanCloud logo (house + cloud mark and wordmark). */
export function BrandLogo({
  className,
  markClassName: _markClassName,
  sparkle: _sparkle = false,
}: {
  className?: string;
  markClassName?: string;
  sparkle?: boolean;
}) {
  return (
    <span className={cn("relative inline-flex h-12 max-w-full w-auto shrink-0 items-center justify-center overflow-hidden", className)}>
      <img
        src="/sadancloud-logo.png?v=4"
        alt="SadanCloud — Your Society's Digital Home"
        className="h-full max-h-full max-w-full w-auto object-contain"
      />
    </span>
  );
}
