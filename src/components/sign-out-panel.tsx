import { useState } from "react";
import { Panel } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { signOutEverything } from "@/lib/session";
import { useActiveSocietySlug } from "@/lib/society-url";

export function SignOutStepIcon({
  className = "size-6",
  houseColor = "#13234a",
  personColor = "#d97706",
}: {
  className?: string;
  houseColor?: string;
  personColor?: string;
}) {
  return (
    <svg className={className} viewBox="1 2 22 20" aria-hidden="true">
      <path
        fill={houseColor}
        d="M8 3.2 1.8 8.6v1.4h1.6V19.6a1 1 0 0 0 1 1h5.8v-2H5.4V9.0L8 6.7l2.8 2.5V11h2V8.6L8 3.2Z"
      />
      <circle cx="16.8" cy="7.2" r="2.05" fill={personColor} />
      <path
        fill="none"
        stroke={personColor}
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M16.2 9.8 15.2 14.5M12.2 13.3l3.6-2 3.8 1.9M15.2 14.5l-3.4 3.1-.4 2.8M15.2 14.5l3.3 2.2 1.5 3.7"
      />
    </svg>
  );
}

export function SignOutPanel() {
  const activeSlug = useActiveSocietySlug();
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    setBusy(true);
    try {
      await signOutEverything({ skipSessionEvent: true });
      const authUrl = activeSlug ? `/auth?society=${encodeURIComponent(activeSlug)}` : "/auth";
      window.location.replace(authUrl);
    } catch {
      setBusy(false);
    }
  }

  return (
    <Panel className="border-rose-200/80">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#13234a] sm:text-xl">Account sign out</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            End your SadanCloud session on this device.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={handleSignOut}
          aria-label="Sign out"
          className="gap-2 rounded-xl border-rose-200 bg-rose-50/70 px-4 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-100 hover:text-rose-800 [&_svg]:size-5"
        >
          <SignOutStepIcon houseColor="#13234a" personColor="#e11d48" />
          <span>{busy ? "Signing out…" : "Sign out"}</span>
        </Button>
      </div>
    </Panel>
  );
}
