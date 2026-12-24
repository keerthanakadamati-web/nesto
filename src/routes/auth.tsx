import { BrandMark } from "@/components/brand-logo";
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
    <main className="min-h-screen bg-[#f1f5f9]">
      {/* PhonePe Classic Deep Navy Header */}
      <header className="rounded-b-[28px] bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] px-4 pb-16 pt-6 text-white shadow-md sm:px-6 sm:pb-20 sm:pt-8">
        <div className="mx-auto max-w-md">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white p-1.5 shadow-md sm:size-12">
                <BrandMark className="size-8 sm:size-9" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-extrabold uppercase tracking-wide text-white">
                  SadanCloud
                </div>
                <div className="truncate text-xs font-medium text-sky-200">
                  Your Society&apos;s Digital Home
                </div>
              </div>
            </div>
            {targetSociety ? (
              <span className="shrink-0 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-sky-100 backdrop-blur-sm">
                {formatSocietyName(targetSociety.name)}
              </span>
            ) : (
              <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-sky-100">
                Portal
              </span>
            )}
          </div>

          <h2 className="mt-5 font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
            {mode === "forgot" ? "Forgot password" : mode === "first_password" ? "Set your new password" : "Sign in to your account"}
          </h2>
          <p className="mt-1 text-xs text-slate-200 sm:text-sm">
            {mode === "forgot"
              ? "We will send a password reset link to your registered email."
              : mode === "first_password"
                ? "Create a strong password to protect your flat account."
                : "View dues, pay maintenance, receipts & society updates"}
          </p>
        </div>
      </header>

      {/* Overlapping Crisp White Form Card */}
      <div className="relative z-10 mx-auto -mt-10 w-full max-w-md px-3.5 pb-12 sm:px-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-lg sm:p-7">
          <form onSubmit={submit} className="space-y-4">
            {mode === "signin" && (
              <div ref={apartmentBoxRef} className="relative">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600 sm:text-sm">Apartment</span>
                  <div className="relative mt-1.5">
                    <Building2
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={apartmentOpen ? apartmentSearch : targetSociety ? formatSocietyName(targetSociety.name) : ""}
                      placeholder={targetSociety ? formatSocietyName(targetSociety.name) : "Search your apartment name…"}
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
                      className={`w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 text-base text-slate-900 outline-none placeholder:text-sm placeholder:text-slate-400 focus:border-[#13234a] focus:ring-2 focus:ring-[#13234a]/15 ${
                        targetSociety ? "pr-10" : "pr-4"
                      }`}
                    />
                    {targetSociety && (
                      <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center">
                        <button
                          type="button"
                          onClick={clearApartment}
                          aria-label="Clear selected apartment"
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </label>
                {apartmentOpen && apartmentSearch.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                    {(() => {
                      const matches = filterApartmentChoices(apartments, apartmentSearch);
                      if (!apartmentsLoaded) {
                        return <p className="px-3 py-2.5 text-center text-xs text-slate-500">Searching apartments…</p>;
                      }
                      if (!matches.length) {
                        return <p className="px-3 py-2.5 text-center text-xs text-slate-500">No matching apartment found.</p>;
                      }
                      return matches.map((apt) => {
                        const active = targetSociety?.id === apt.id;
                        return (
                          <button
                            key={apt.id}
                            type="button"
                            onClick={() => selectApartment(apt)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                              active ? "bg-sky-50 font-semibold text-[#13234a]" : "text-slate-800 hover:bg-slate-100"
                            }`}
                          >
                            <span className="truncate font-medium">{apt.name}</span>
                            {apt.city ? (
                              <span className="shrink-0 text-xs text-slate-500">{apt.city}</span>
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
                <span className="text-xs font-semibold text-slate-600 sm:text-sm">Email</span>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="email"
                    value={email}
                    autoComplete="email"
                    required
                    aria-label="Email"
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-4 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#13234a] focus:ring-2 focus:ring-[#13234a]/15"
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
                  className="h-auto px-0 py-0.5 text-xs font-bold text-[#13234a] sm:text-sm"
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
            <PrimaryButton type="submit" className="w-full rounded-full py-3 text-sm font-bold shadow-md" disabled={busy}>
              {busy ? "Please wait…" : mode === "forgot" ? "Send reset email" : mode === "first_password" ? "Update password & continue" : "Sign in"}
            </PrimaryButton>
          </form>
          {mode === "forgot" && (
            <div className="mt-4">
              <QuietButton onClick={() => { setMode("signin"); setError(""); setOk(""); }} className="w-full rounded-full">
                Back to Login
              </QuietButton>
            </div>
          )}
          {mode === "signin" && (
            <p className="mt-4 text-center text-xs leading-relaxed text-slate-500">
              {targetSociety
                ? "Residents: sign in with your registered email and temporary password (or the password from your committee)."
                : "Leave Apartment blank for Admin, or search your apartment above."}
            </p>
          )}
          {!installedStandalone && (installPrompt || installParam === "1") && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">Install SadanCloud App</p>
                  <p className="text-xs text-slate-500">Opens directly on this sign-in portal, not the website.</p>
                </div>
                <QuietButton onClick={() => void triggerInstall()} className="shrink-0">
                  <Download className="mr-1.5 size-4" />
                  Install App
                </QuietButton>
              </div>
              {installHint ? <p className="mt-2.5 text-xs font-medium text-[#13234a]">{installHint}</p> : null}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
