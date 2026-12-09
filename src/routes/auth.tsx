import { BrandLogo } from "@/components/brand-logo";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Building2, Download, Lock, Mail, X } from "lucide-react";

import { Notice, PrimaryButton, QuietButton } from "@/components/app-ui";
import { getFirebaseAuth, getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { sendPasswordResetEmail, signInWithEmailAndPassword, signOut, updatePassword } from "firebase/auth";
import { collection, doc, getDoc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { isCommittee } from "@/lib/permissions";
import { PasswordField } from "@/components/password-field";
import { Button } from "@/components/ui/button";
import { formatSocietyName } from "@/lib/format";
import { societyDate, societyDateFromTimestamp } from "@/lib/accounting-date";
import { clearPilotTermsCache, fetchUserPilotTermsStatus, requiresPilotAcceptance } from "@/lib/pilot-terms";
import { clearSessionCache, fetchUserRole, loadSessionInfo } from "@/lib/session";
import { filterApartmentChoices, validateSocietyLogin, type ApartmentChoice } from "@/lib/society-scope";
import { societyPath } from "@/lib/society-url";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { society?: string; install?: string } => ({
    ...(s["society"] ? { society: String(s["society"]) } : {}),
    ...(s["install"] ? { install: String(s["install"]) } : {}),
  }),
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

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function AuthPage() {
  const navigate = useNavigate();
  const { society: societySlug, install: installParam } = Route.useSearch();
  const [targetSociety, setTargetSociety] = useState<{ id: string; slug: string; name: string } | null>(null);
  const [apartments, setApartments] = useState<ApartmentChoice[]>([]);
  const [apartmentsLoaded, setApartmentsLoaded] = useState(false);
  const [apartmentSearch, setApartmentSearch] = useState("");
  const [apartmentOpen, setApartmentOpen] = useState(false);
  const apartmentBoxRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);
  const [mode, setMode] = useState<"signin" | "forgot" | "first_password">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [ok, setOk] = useState("");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installedStandalone, setInstalledStandalone] = useState(false);
  const [installHint, setInstallHint] = useState("");

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setInstalledStandalone(standalone);
    if (standalone) return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setInstalledStandalone(true);
      setInstallHint("App installed! Open SadanCloud from your home screen anytime to sign in.");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/push-sw.js", { scope: "/" }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    let active = true;
    getFirebaseUser()
      .then(async (user) => {
        if (!active || !user || submittingRef.current) return;
        const roleSnap = await getDoc(doc(getFirebaseFirestore(), "user_roles", user.uid)).catch(() => null);
        if (!active || submittingRef.current) return;
        if (roleSnap?.exists() && roleSnap.data()["must_change_password"] === true) {
          setMode("first_password");
          setOk("Welcome! For your security, please set a new password before continuing.");
          return;
        }
        const pilotTerms = await fetchUserPilotTermsStatus(user.uid).catch(() => null);
        if (!active || submittingRef.current) return;
        if (pilotTerms && requiresPilotAcceptance(pilotTerms)) {
          navigate({ to: "/pilot-terms", replace: true });
          return;
        }
        await routeByRole(user.uid, societySlug);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  async function triggerInstall() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      setInstallPrompt(null);
      if (choice.outcome === "accepted") {
        setInstalledStandalone(true);
        setInstallHint("App installed! Your home-screen icon will open this sign-in page directly.");
      }
      return;
    }
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as unknown as { MSStream?: unknown }).MSStream;
    setInstallHint(
      isIos
        ? "On iPhone/iPad (Safari): tap the Share icon (↑) at the bottom and choose 'Add to Home Screen'."
        : "In Chrome/Edge: tap the browser menu (⋮) and choose 'Install app' or 'Add to Home screen'.",
    );
  }

  useEffect(() => {
    let active = true;
    getDocs(collection(getFirebaseFirestore(), "societies"))
      .then((snap) => {
        if (!active) return;
        const rows: ApartmentChoice[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            slug: typeof data["slug"] === "string" ? data["slug"].trim() : "",
            name: formatSocietyName(typeof data["name"] === "string" ? data["name"] : d.id),
            city: typeof data["city"] === "string" ? data["city"].trim() : null,
            status: typeof data["status"] === "string" ? data["status"].trim().toLowerCase() : null,
          };
        });
        setApartments(rows);
        setApartmentsLoaded(true);
      })
      .catch(() => {
        if (active) setApartmentsLoaded(true);
      });
    return () => { active = false; };
  }, []);

  function selectApartment(apt: ApartmentChoice) {
    setError("");
    setRedirectUrl(null);
    setOk("");
    setApartmentSearch("");
    setApartmentOpen(false);
    setTargetSociety({ id: apt.id, slug: apt.slug, name: apt.name });
    navigate({ to: "/auth", search: { society: apt.slug }, replace: true });
  }

  function clearApartment() {
    setError("");
    setRedirectUrl(null);
    setApartmentSearch("");
    setApartmentOpen(false);
    setTargetSociety(null);
    navigate({ to: "/auth", search: {}, replace: true });
  }

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (apartmentBoxRef.current && !apartmentBoxRef.current.contains(event.target as Node)) {
        setApartmentOpen(false);
        setApartmentSearch("");
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    let active = true;
    if (!societySlug) {
      setTargetSociety(null);
      return;
    }
    getDocs(query(collection(getFirebaseFirestore(), "societies"), where("slug", "==", societySlug)))
      .then((snap) => {
        if (!active) return;
        const first = snap.docs[0];
        if (!first) { setTargetSociety(null); return; }
        const data = first.data();
        setTargetSociety({
          id: first.id,
          slug: String(data["slug"] ?? societySlug),
          name: String(data["name"] ?? societySlug),
        });
      })
      .catch(() => { if (active) setTargetSociety(null); });
    return () => { active = false; };
  }, [societySlug]);

  async function routeByRole(userId: string, overrideSlug?: string | null) {
    const { role } = await fetchUserRole(userId);
    const isAdmin = isCommittee(role);
    const target = isAdmin ? "/dashboard" : "/my-flat";
    if (role === "admin") {
      navigate({ to: target, replace: true });
      return;
    }
    const info = await loadSessionInfo().catch(() => null);
    const slug = overrideSlug ?? targetSociety?.slug ?? info?.societySlug ?? null;
    navigate({ to: societyPath(target, slug) as never, replace: true });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    submittingRef.current = true;
    setBusy(true);
    setError("");
    setRedirectUrl(null);
    setOk("");
    try {
      if (mode === "first_password") {
        const user = getFirebaseAuth().currentUser;
        if (!user) {
          setMode("signin");
          setError("Session expired. Please sign in again.");
          return;
        }
        if (newPassword.length < 8) {
          setError("Please choose a new password of at least 8 characters.");
          return;
        }
        if (newPassword !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        if (newPassword === password) {
          setError("Please choose a new password different from your temporary password.");
          return;
        }
        await updatePassword(user, newPassword);
        const roleRef = doc(getFirebaseFirestore(), "user_roles", user.uid);
        const existingRoleSnap = await getDoc(roleRef).catch(() => null);
        await updateDoc(roleRef, {
          must_change_password: false,
          ...(existingRoleSnap?.exists() && !existingRoleSnap.data()["first_login_date"]
            ? { first_login_date: societyDate() }
            : {}),
        });
        clearSessionCache();
        const pilotTerms = await fetchUserPilotTermsStatus(user.uid);
        if (requiresPilotAcceptance(pilotTerms)) {
          navigate({ to: "/pilot-terms", replace: true });
          return;
        }
        await routeByRole(user.uid);
        return;
      }

      if (mode === "forgot") {
        await sendPasswordResetEmail(getFirebaseAuth(), email.trim(), {
          url: `${window.location.origin}/reset-password`,
        });
        setOk("If this email is registered, you’ll receive a password-reset link. Please check your inbox and spam folder.");
        return;
      }

      const result = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
      await result.user.getIdToken(true);
      clearSessionCache();
      clearPilotTermsCache();
      let resolvedTargetSociety = targetSociety;
      if (!resolvedTargetSociety && societySlug) {
        const socSnap = await getDocs(
          query(collection(getFirebaseFirestore(), "societies"), where("slug", "==", societySlug)),
        ).catch(() => null);
        const first = socSnap?.docs[0];
        if (first) {
          const data = first.data();
          resolvedTargetSociety = {
            id: first.id,
            slug: String(data["slug"] ?? societySlug),
            name: String(data["name"] ?? societySlug),
          };
          setTargetSociety(resolvedTargetSociety);
        }
      }
      const { role, societyId } = await fetchUserRole(result.user.uid);
      if (role !== "admin" && (!resolvedTargetSociety || societyId !== resolvedTargetSociety.id)) {
        let userSocietyName: string | null = null;
        let userSocietySlug: string | null = null;
        let userSocietyCode: string | null = null;
        if (societyId) {
          const ownSnap = await getDoc(doc(getFirebaseFirestore(), "societies", societyId)).catch(() => null);
          if (ownSnap?.exists()) {
            const own = ownSnap.data();
            userSocietyName = typeof own["name"] === "string" ? own["name"] : null;
            userSocietySlug = typeof own["slug"] === "string" ? own["slug"] : null;
            userSocietyCode = typeof own["code"] === "string" ? own["code"] : null;
          }
        }
        const check = validateSocietyLogin({
          role,
          userSocietyId: societyId,
          targetSocietyId: resolvedTargetSociety?.id ?? null,
          targetSocietyName: resolvedTargetSociety?.name ?? null,
          userSocietyName,
          userSocietySlug,
          userSocietyCode,
          origin: typeof window !== "undefined" ? window.location.origin : null,
        });
        if (!check.allowed) {
          await signOut(getFirebaseAuth());
          clearSessionCache();
          setError(check.message);
          setRedirectUrl(check.redirectUrl);
          return;
        }
      }
      const roleSnap = await getDoc(doc(getFirebaseFirestore(), "user_roles", result.user.uid)).catch(() => null);
      if (roleSnap?.exists() && roleSnap.data()["must_change_password"] === true) {
        setMode("first_password");
        setOk("Welcome! For your security, please set a new password before continuing.");
        return;
      }
      const createdDay = societyDateFromTimestamp(result.user.metadata?.creationTime ?? null);
      if (roleSnap?.exists() && !roleSnap.data()["first_login_date"] && (!createdDay || createdDay >= "2026-12-09")) {
        await updateDoc(doc(getFirebaseFirestore(), "user_roles", result.user.uid), {
          first_login_date: societyDate(),
        }).catch(() => {});
        clearSessionCache();
      }
      const pilotTerms = await fetchUserPilotTermsStatus(result.user.uid);
      if (requiresPilotAcceptance(pilotTerms)) {
        navigate({ to: "/pilot-terms", replace: true });
        return;
      }
      await routeByRole(result.user.uid, resolvedTargetSociety?.slug);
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
          <div className="mb-3 flex justify-center">
            {targetSociety ? (
              <p className="inline-block rounded-full bg-sidebar-accent px-3 py-1 text-center text-xs font-semibold text-sidebar-accent-foreground">
                {formatSocietyName(targetSociety.name)}
              </p>
            ) : (
              <p className="inline-block rounded-full bg-muted px-3 py-1 text-center text-xs font-semibold text-muted-foreground">
                SadanCloud
              </p>
            )}
          </div>
          <h2 className="text-center font-display text-xl font-bold tracking-tight">
            {mode === "forgot" ? "Forgot password" : mode === "first_password" ? "Set your new password" : "Sign in to your account"}
          </h2>
          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === "signin" && (
              <div ref={apartmentBoxRef} className="relative">
                <label className="block">
                  <span className="text-sm font-medium text-muted-foreground">Apartment</span>
                  <div className="relative mt-1.5">
                    <Building2
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={apartmentOpen ? apartmentSearch : targetSociety ? formatSocietyName(targetSociety.name) : ""}
                      placeholder={targetSociety ? formatSocietyName(targetSociety.name) : "Search your apartment (or leave blank for Admin)"}
                      aria-label="Apartment"
                      role="combobox"
                      aria-expanded={apartmentOpen && apartmentSearch.trim().length >= 2}
                      autoComplete="off"
                      onFocus={() => {
                        setApartmentSearch("");
                        setApartmentOpen(true);
                      }}
                      onChange={(e) => {
                        setApartmentSearch(e.target.value);
                        if (!apartmentOpen) setApartmentOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setApartmentOpen(false);
                          setApartmentSearch("");
                        }
                      }}
                      className="w-full rounded-lg bg-card py-3 pl-11 pr-11 text-base text-foreground ring-1 ring-input outline-none placeholder:text-sm placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                    />
                    {targetSociety && (
                      <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center">
                        <button
                          type="button"
                          onClick={clearApartment}
                          aria-label="Clear selected apartment"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </label>
                {apartmentOpen && apartmentSearch.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-border bg-card p-1.5 shadow-lg">
                    {(() => {
                      const matches = filterApartmentChoices(apartments, apartmentSearch);
                      if (!apartmentsLoaded) {
                        return <p className="px-3 py-2.5 text-center text-xs text-muted-foreground">Searching apartments…</p>;
                      }
                      if (!matches.length) {
                        return <p className="px-3 py-2.5 text-center text-xs text-muted-foreground">No matching apartment found.</p>;
                      }
                      return matches.map((apt) => {
                        const active = targetSociety?.id === apt.id;
                        return (
                          <button
                            key={apt.id}
                            type="button"
                            onClick={() => selectApartment(apt)}
                            className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition ${
                              active ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground" : "text-foreground hover:bg-muted"
                            }`}
                          >
                            <span className="truncate font-medium">{apt.name}</span>
                            {apt.city ? (
                              <span className="shrink-0 text-xs text-muted-foreground">{apt.city}</span>
                            ) : null}
                          </button>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            )}
            {mode !== "first_password" && (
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
            )}
            {mode === "signin" && <PasswordField label="Password" value={password} autoComplete="current-password" required onChange={(e) => setPassword(e.target.value)} />}
            {mode === "first_password" && (
              <>
                <PasswordField label="New password (min 8 characters)" value={newPassword} autoComplete="new-password" required onChange={(e) => setNewPassword(e.target.value)} />
                <PasswordField label="Confirm new password" value={confirmPassword} autoComplete="new-password" required onChange={(e) => setConfirmPassword(e.target.value)} />
              </>
            )}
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
            {error ? (
              <Notice tone="error">
                <span>{error}</span>
                {redirectUrl ? (
                  <a href={redirectUrl} className="mt-2 block font-semibold underline">
                    Go to your society login ({redirectUrl}) →
                  </a>
                ) : null}
              </Notice>
            ) : null}
            {ok ? <Notice tone="ok">{ok}</Notice> : null}
            <PrimaryButton type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "forgot" ? "Send reset email" : mode === "first_password" ? "Update password & continue" : "Sign in"}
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
              {targetSociety
                ? "Residents: sign in with your registered email and temporary password (your mobile number if you self-onboarded, or the password from your committee). You will be asked to change your password on first login."
                : "Administrators: sign in with your SadanCloud admin email and password."}
            </p>
          )}
          {!installedStandalone && (installPrompt || installParam === "1") && (
            <div className="mt-5 rounded-xl border border-border bg-muted/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">Install SadanCloud App</p>
                  <p className="text-xs text-muted-foreground">Opens directly on this sign-in portal, not the website.</p>
                </div>
                <QuietButton onClick={() => void triggerInstall()} className="shrink-0">
                  <Download className="mr-1.5 size-4" />
                  Install App
                </QuietButton>
              </div>
              {installHint ? <p className="mt-2.5 text-xs font-medium text-primary">{installHint}</p> : null}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
