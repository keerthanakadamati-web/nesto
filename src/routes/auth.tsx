import { BrandLogo } from "@/components/brand-logo";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Lock, Mail } from "lucide-react";

import { Notice, PrimaryButton, QuietButton } from "@/components/app-ui";
import { getFirebaseAuth, getFirebaseUser } from "@/integrations/firebase/client";
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { isCommittee } from "@/lib/permissions";
import { PasswordField } from "@/components/password-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { acceptUserPilotTerms, fetchPublicPilotTerms, signInWithPilotAcceptance } from "@/lib/pilot-terms";
import { clearSessionCache, fetchUserRole } from "@/lib/session";

const publicPilotTerms = queryOptions({
  queryKey: ["public-pilot-terms"],
  queryFn: fetchPublicPilotTerms,
  staleTime: 60_000,
});

export const Route = createFileRoute("/auth")({
  ssr: false,
  loader: ({ context }) => context.queryClient.ensureQueryData(publicPilotTerms),
  head: () => ({
    meta: [
      { title: "Sign in — SadanCloud" },
      {
        name: "description",
        content: "Sign in to see your flat's maintenance dues or to open the committee dashboard.",
      },
      { property: "og:title", content: "Sign in — SadanCloud" },
      { property: "og:description", content: "Sign in to your apartment maintenance accounts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

/* Subtle society open-space illustration (trees, cars, and residents) drawn with inline SVG. */
function SkylineIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 320"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-56 w-full text-primary/20 sm:h-72"
      fill="none"
    >
      <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {/* Rolling open lawn */}
        <path d="M0 302 Q240 278 480 302 T960 302 T1440 302" />
        <path d="M0 318 H1440" />

        {/* Left big leafy tree */}
        <path d="M96 302 V215 M96 245 L78 228 M96 236 L116 220" />
        <circle cx="96" cy="186" r="42" fill="currentColor" fillOpacity="0.06" />
        <circle cx="66" cy="204" r="26" fill="currentColor" fillOpacity="0.06" />
        <circle cx="126" cy="204" r="28" fill="currentColor" fillOpacity="0.06" />

        {/* Left smaller tree */}
        <path d="M210 302 V248" />
        <circle cx="210" cy="224" r="28" fill="currentColor" fillOpacity="0.06" />

        {/* Left society residents chatting */}
        <circle cx="272" cy="242" r="9" fill="currentColor" fillOpacity="0.08" />
        <path d="M272 251 V280 M272 260 L258 272 M272 260 L286 270 M272 280 L263 302 M272 280 L281 302" />
        <circle cx="304" cy="246" r="8.5" fill="currentColor" fillOpacity="0.08" />
        <path d="M304 255 V282 M304 263 L292 272 M304 263 L316 274 M304 282 L296 302 M304 282 L312 302" />

        {/* Left parked car */}
        <path d="M342 292 H444 C448 292 450 288 449 282 L444 268 H422 L408 248 H368 L354 268 H338 C335 268 334 272 335 280 L337 290 C338 291 340 292 342 292 Z" fill="currentColor" fillOpacity="0.06" />
        <path d="M362 268 L372 253 H404 L416 268" />
        <circle cx="362" cy="294" r="10" fill="white" />
        <circle cx="424" cy="294" r="10" fill="white" />

        {/* Right parked car */}
        <path d="M998 292 H1100 C1104 292 1106 288 1105 282 L1100 268 H1078 L1064 248 H1024 L1010 268 H994 C991 268 990 272 991 280 L993 290 C994 291 996 292 998 292 Z" fill="currentColor" fillOpacity="0.06" />
        <path d="M1018 268 L1028 253 H1060 L1072 268" />
        <circle cx="1018" cy="294" r="10" fill="white" />
        <circle cx="1080" cy="294" r="10" fill="white" />

        {/* Right society residents walking (parent + child) */}
        <circle cx="1152" cy="242" r="9" fill="currentColor" fillOpacity="0.08" />
        <path d="M1152 251 V280 M1152 260 L1138 272 M1152 260 L1168 274 M1152 280 L1143 302 M1152 280 L1161 302" />
        <circle cx="1182" cy="260" r="7" fill="currentColor" fillOpacity="0.08" />
        <path d="M1182 267 V286 M1182 273 L1170 276 M1182 273 L1192 280 M1182 286 L1176 302 M1182 286 L1188 302" />

        {/* Right park bench & lamp */}
        <path d="M1226 286 H1274 M1230 274 H1270 M1234 286 V302 M1266 286 V302" />
        <path d="M1292 302 V222 C1292 214 1302 214 1302 222" />
        <circle cx="1302" cy="226" r="5" fill="currentColor" fillOpacity="0.12" />

        {/* Right leafy trees */}
        <path d="M1354 302 V210 M1354 242 L1336 224 M1354 232 L1374 216" />
        <circle cx="1354" cy="180" r="44" fill="currentColor" fillOpacity="0.06" />
        <circle cx="1322" cy="200" r="28" fill="currentColor" fillOpacity="0.06" />
        <circle cx="1386" cy="200" r="26" fill="currentColor" fillOpacity="0.06" />
      </g>
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const { data: terms } = useSuspenseQuery(publicPilotTerms);
  const queryClient = useQueryClient();

  async function routeByRole(userId: string) {
    const { role } = await fetchUserRole(userId);
    const isAdmin = isCommittee(role);
    navigate({ to: isAdmin ? "/dashboard" : "/my-flat", replace: true });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOk("");
    try {
      if (mode === "forgot") {
        await sendPasswordResetEmail(getFirebaseAuth(), email.trim(), {
          url: `${window.location.origin}/reset-password`,
        });
        setOk("If this email is registered, you’ll receive a password-reset link. Please check your inbox and spam folder.");
        return;
      }

      const user = await signInWithPilotAcceptance({
        acknowledged,
        version: terms.version,
        signIn: async () => {
          const result = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
          return result.user;
        },
        accept: async () => {
          const signedInUser = await getFirebaseUser();
          if (!signedInUser) throw new Error("Acceptance could not be saved. Please try again.");
          await acceptUserPilotTerms(signedInUser, terms);
        },
        signOut: async () => {
          await queryClient.cancelQueries();
          queryClient.clear();
          clearSessionCache();
          await signOut(getFirebaseAuth());
        },
      });
      await routeByRole(user.uid);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/invalid-credential|wrong-password|user-not-found|invalid-email/i.test(msg)) {
        setError("Incorrect login");
      } else {
        setError(msg.replace(/^Firebase:\s*/i, "") || "Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-white px-4 py-12">
      <SkylineIllustration />
      <div className="relative z-10 w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          <div className="logo-3d-sparkle">
            <BrandLogo sparkle className="h-40 w-auto sm:h-44" />
          </div>
        </div>

        <div className="mt-7 rounded-lg bg-card p-6 shadow-card ring-1 ring-border sm:p-8">
          <h2 className="font-display text-xl font-bold tracking-tight">
            {mode === "forgot" ? "Forgot password" : "Sign in to your account"}
          </h2>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <label className="block">
              <span className="text-sm font-medium text-muted-foreground">Email</span>
              <div className="relative mt-1.5">
                <Mail
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="email"
                  value={email}
                  autoComplete="email"
                  required
                  aria-label="Email"
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg bg-card py-3 pl-11 pr-4 text-base text-foreground ring-1 ring-input outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                />
              </div>
            </label>
            {mode === "signin" && <PasswordField label="Password" value={password} autoComplete="current-password" required onChange={(e) => setPassword(e.target.value)} />}
            {mode === "signin" && (
              <div className="flex justify-end">
                <Button variant="link"
                  type="button"
                  onClick={() => { setMode("forgot"); setPassword(""); setError(""); setOk(""); }}
                  className="px-0 text-sm font-semibold"
                >
                  Forgot password?
                </Button>
              </div>
            )}
            {error ? <Notice tone="error">{error}</Notice> : null}
            {ok ? <Notice tone="ok">{ok}</Notice> : null}
            {mode === "signin" && <div className="space-y-3 border-t border-border pt-4">
              <p className="text-sm font-semibold text-primary">Pilot testing acknowledgment</p>
              <details className="rounded-lg border border-border bg-background p-3">
                <summary className="cursor-pointer text-sm font-medium">Read Terms & Conditions</summary>
                <div tabIndex={0} aria-label="Pilot terms and conditions" className="mt-3 max-h-64 overflow-y-auto text-sm leading-6 text-muted-foreground">
                  <p className="mb-3 font-semibold text-foreground">{terms.title} · {terms.version}</p>
                  {terms.text.split("\n\n").map((paragraph, index) => <p key={index} className="mb-4 whitespace-pre-line last:mb-0">{paragraph}</p>)}
                </div>
              </details>
              <label htmlFor="pre-login-terms" className="flex cursor-pointer items-start gap-3 text-sm leading-6">
                <Checkbox id="pre-login-terms" className="mt-1 size-5 shrink-0" checked={acknowledged} disabled={busy} onCheckedChange={value => setAcknowledged(value === true)} />
                <span>I have read, understood, and accept the Pilot Evaluation Agreement &amp; Privacy Notice. I confirm that I am fully authorized by my Resident Welfare Association / Managing Committee to execute this agreement and run this pilot on behalf of my society.</span>
              </label>
            </div>}
            <PrimaryButton type="submit" className="w-full" disabled={busy || (mode === "signin" && !acknowledged)}>
              {busy ? "Please wait…" : mode === "forgot" ? "Send reset email" : "Sign in"}
            </PrimaryButton>
          </form>
          {mode === "forgot" && (
            <div className="mt-5">
              <QuietButton onClick={() => { setMode("signin"); setError(""); setOk(""); }}>
                Back to Login
              </QuietButton>
            </div>
          )}
          {mode === "signin" && (
            <p className="mt-5 text-sm text-muted-foreground">
              Residents: use the email and password given by the committee.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
