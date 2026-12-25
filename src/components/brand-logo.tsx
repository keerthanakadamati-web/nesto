import { cn } from "@/lib/utils";

/** House + cloud icon mark for SadanCloud. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/sadancloud-mark.png?v=2"
      alt="SadanCloud"
      className={cn("size-7 shrink-0 object-contain", className)}
    />
  );
}

const HOUSE_CLOUD_EDGE_PATH =
  "M 212 4 L 234 4 L 262 14 L 264 19 L 277 31 L 284 48 L 300 46 L 312 49 L 321 53 L 330 62 L 336 76 L 335 95 L 351 104 L 359 113 L 369 134 L 367 162 L 354 184 L 344 192 L 320 199 L 86 199 L 76 196 L 70 189 L 66 178 L 66 138 L 63 136 L 49 138 L 41 129 L 40 117 L 41 113 L 73 86 L 74 46 L 78 42 L 105 42 L 109 44 L 110 51 L 114 52 L 136 33 L 146 31 L 154 33 L 163 40 L 167 38 L 173 26 L 189 13 L 211 5 Z";

/** Full SadanCloud logo matching the login screen. */
export function BrandLogo({
  className,
  markClassName: _markClassName,
  sparkle = false,
}: {
  className?: string;
  markClassName?: string;
  sparkle?: boolean;
}) {
  return (
    <span className={cn("relative inline-flex h-11 w-auto shrink-0 items-center justify-center", className)}>
      <img
        src="/sadancloud-logo.png?v=2"
        alt="SadanCloud — Your Society's Digital Home"
        className="h-full w-auto object-contain"
      />
      {sparkle && (
        <svg
          viewBox="0 0 409 311"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <path
            d={HOUSE_CLOUD_EDGE_PATH}
            pathLength={100}
            fill="none"
            stroke="rgba(56, 189, 248, 0.7)"
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="18 82"
            className="logo-edge-sparkle"
            style={{ filter: "blur(2.5px)" }}
          />
          <path
            d={HOUSE_CLOUD_EDGE_PATH}
            pathLength={100}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="14 86"
            className="logo-edge-sparkle"
          />
          <path
            d={HOUSE_CLOUD_EDGE_PATH}
            pathLength={100}
            fill="none"
            stroke="#ffffff"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="7 93"
            className="logo-edge-sparkle"
          />
        </svg>
      )}
    </span>
  );
}
