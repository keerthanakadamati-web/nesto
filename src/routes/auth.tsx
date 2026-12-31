import { BrandMark } from "@/components/brand-logo";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Building2, Download, Lock, Mail, X } from "lucide-react";

import { Notice, PrimaryButton, QuietButton } from "@/components/app-ui";
import { PageLoader } from "@/components/page-loader";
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
import {
  clearPinnedSociety,
  filterApartmentChoices,
  readPinnedSociety,
  reconcilePinnedSociety,
  savePinnedSociety,
  validateSocietyLogin,
  type ApartmentChoice,
} from "@/lib/society-scope";
import { societyPath } from "@/lib/society-url";
import { logSecurityEventClient } from "@/lib/security-client";
import { checkLoginRateLimit } from "@/lib/security.functions";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { society?: string; install?: string } => ({
    ...(s["society"] ? { society: String(s["society"]) } : {}),
    ...(s["install"] ? { install: String(s["install"]) } : {}),
  }),
  beforeLoad: async ({ search }) => {
    const user = await getFirebaseUser().catch(() => null);
    if (!user) return { initialMode: "signin" as const };
    const [roleSnap, pilotTerms, info] = await Promise.all([
      getDoc(doc(getFirebaseFirestore(), "user_roles", user.uid)).catch(() => null),
      fetchUserPilotTermsStatus(user.uid).catch(() => null),
      loadSessionInfo().catch(() => null),
    ]);
    if (roleSnap?.exists() && roleSnap.data()["must_change_password"] === true) {
      return { initialMode: "first_password" as const };
    }
    if (pilotTerms && requiresPilotAcceptance(pilotTerms)) {
      throw redirect({ to: "/pilot-terms", replace: true });
    }
    const role = info?.role ?? null;
    const target = isCommittee(role) ? "/dashboard" : "/my-flat";
    if (role === "admin") {
      throw redirect({ to: target, replace: true });
    }
    const slug = info?.societySlug ?? search.society ?? null;
    throw redirect({ to: societyPath(target, slug) as never, replace: true });
  },
  pendingComponent: () => <PageLoader title="Opening SadanCloud…" />,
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

/* Subtle society open-space & apartment illustration (apartments, trees, cars, and residents) drawn with inline SVG. */
function SkylineIllustration() {
  return (
    <>
      {/* Desktop / tablet full panoramic scene framing the Sign-In card */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 320"
        preserveAspectRatio="xMidYMax slice"
        className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-72 w-full text-[#13234a]/20 sm:block"
        fill="none"
      >
        <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          {/* Rolling open lawn */}
          <path d="M0 302 Q240 278 480 302 T960 302 T1440 302" />
          <path d="M0 318 H1440" />

          {/* Left apartment block */}
          <rect x="20" y="96" width="112" height="206" rx="6" fill="currentColor" fillOpacity="0.04" />
          <rect x="38" y="118" width="22" height="24" rx="3" />
          <rect x="74" y="118" width="22" height="24" rx="3" />
          <rect x="38" y="158" width="22" height="24" rx="3" />
          <rect x="74" y="158" width="22" height="24" rx="3" />
          <rect x="38" y="198" width="22" height="24" rx="3" />
          <rect x="74" y="198" width="22" height="24" rx="3" />
          <path d="M56 302 V258 H80 V302" />

          {/* Left big leafy tree */}
          <path d="M168 302 V215 M168 245 L150 228 M168 236 L188 220" />
          <circle cx="168" cy="186" r="38" fill="currentColor" fillOpacity="0.06" />
          <circle cx="140" cy="204" r="24" fill="currentColor" fillOpacity="0.06" />
          <circle cx="196" cy="204" r="24" fill="currentColor" fillOpacity="0.06" />

          {/* Left smaller tree */}
          <path d="M238 302 V248" />
          <circle cx="238" cy="224" r="26" fill="currentColor" fillOpacity="0.06" />

          {/* Left society residents chatting */}
          <circle cx="286" cy="242" r="9" fill="currentColor" fillOpacity="0.08" />
          <path d="M286 251 V280 M286 260 L272 272 M286 260 L300 270 M286 280 L277 302 M286 280 L295 302" />
          <circle cx="318" cy="246" r="8.5" fill="currentColor" fillOpacity="0.08" />
          <path d="M318 255 V282 M318 263 L306 272 M318 263 L330 274 M318 282 L310 302 M318 282 L326 302" />

          {/* Left parked car */}
          <path d="M352 292 H454 C458 292 460 288 459 282 L454 268 H432 L418 248 H378 L364 268 H348 C345 268 344 272 345 280 L347 290 C348 291 350 292 352 292 Z" fill="currentColor" fillOpacity="0.06" />
          <path d="M372 268 L382 253 H414 L426 268" />
          <circle cx="372" cy="294" r="10" fill="#f1f5f9" />
          <circle cx="434" cy="294" r="10" fill="#f1f5f9" />

          {/* Right parked car */}
          <path d="M988 292 H1090 C1094 292 1096 288 1095 282 L1090 268 H1068 L1054 248 H1014 L1000 268 H984 C981 268 980 272 981 280 L983 290 C984 291 986 292 988 292 Z" fill="currentColor" fillOpacity="0.06" />
          <path d="M1008 268 L1018 253 H1050 L1062 268" />
          <circle cx="1008" cy="294" r="10" fill="#f1f5f9" />
          <circle cx="1070" cy="294" r="10" fill="#f1f5f9" />

          {/* Right society residents walking (parent + child) */}
          <circle cx="1136" cy="242" r="9" fill="currentColor" fillOpacity="0.08" />
          <path d="M1136 251 V280 M1136 260 L1122 272 M1136 260 L1152 274 M1136 280 L1127 302 M1136 280 L1145 302" />
          <circle cx="1166" cy="260" r="7" fill="currentColor" fillOpacity="0.08" />
          <path d="M1166 267 V286 M1166 273 L1154 276 M1166 273 L1176 280 M1166 286 L1160 302 M1166 286 L1172 302" />

          {/* Right park bench & lamp */}
          <path d="M1200 286 H1248 M1204 274 H1244 M1208 286 V302 M1240 286 V302" />
          <path d="M1264 302 V222 C1264 214 1274 214 1274 222" />
          <circle cx="1274" cy="226" r="5" fill="currentColor" fillOpacity="0.12" />

          {/* Right leafy tree */}
          <path d="M1302 302 V216 M1302 246 L1286 230 M1302 238 L1318 224" />
          <circle cx="1302" cy="190" r="34" fill="currentColor" fillOpacity="0.06" />

          {/* Right apartment block */}
          <rect x="1334" y="108" width="96" height="194" rx="6" fill="currentColor" fillOpacity="0.04" />
          <rect x="1350" y="130" width="20" height="22" rx="3" />
          <rect x="1384" y="130" width="20" height="22" rx="3" />
          <rect x="1350" y="168" width="20" height="22" rx="3" />
          <rect x="1384" y="168" width="20" height="22" rx="3" />
          <rect x="1350" y="206" width="20" height="22" rx="3" />
          <rect x="1384" y="206" width="20" height="22" rx="3" />
          <path d="M1368 302 V260 H1390 V302" />
        </g>
      </svg>

      {/* Mobile compact apartment + tree + parked car footer scene */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 120"
        preserveAspectRatio="xMidYMax meet"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full text-[#13234a]/20 sm:hidden"
        fill="none"
      >
        <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 108 Q105 98 210 108 T420 108" />
          {/* Apartment building */}
          <rect x="22" y="22" width="76" height="86" rx="4" fill="currentColor" fillOpacity="0.04" />
          <rect x="34" y="34" width="14" height="14" rx="2" />
          <rect x="58" y="34" width="14" height="14" rx="2" />
          <rect x="34" y="56" width="14" height="14" rx="2" />
          <rect x="58" y="56" width="14" height="14" rx="2" />
          <path d="M46 108 V84 H62 V108" />
          {/* Tree */}
          <path d="M124 108 V68" />
          <circle cx="124" cy="52" r="20" fill="currentColor" fillOpacity="0.06" />
          {/* Parked car */}
          <path d="M168 100 H252 C255 100 257 96 256 91 L252 80 H234 L222 64 H188 L176 80 H164 C162 80 161 84 162 90 L164 98 C165 99 166 100 168 100 Z" fill="currentColor" fillOpacity="0.06" />
          <path d="M184 80 L192 68 H218 L228 80" />
          <circle cx="184" cy="102" r="8" fill="#f1f5f9" />
          <circle cx="236" cy="102" r="8" fill="#f1f5f9" />
          {/* Residents */}
          <circle cx="294" cy="64" r="7" fill="currentColor" fillOpacity="0.08" />
          <path d="M294 71 V92 M294 78 L284 87 M294 78 L304 87 M294 92 L288 108 M294 92 L300 108" />
          {/* Right tree & bench */}
          <path d="M336 96 H368 M340 88 H364 M342 96 V108 M362 96 V108" />
          <path d="M392 108 V66" />
          <circle cx="392" cy="50" r="19" fill="currentColor" fillOpacity="0.06" />
        </g>
      </svg>
    </>
  );
}

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function AuthPage() {
  const navigate = useNavigate();
  const { society: societySlug, install: installParam } = Route.useSearch();
  const routeCtx = Route.useRouteContext() as { initialMode?: "signin" | "first_password" } | undefined;
  const initialMode = routeCtx?.initialMode ?? "signin";
  const [targetSociety, setTargetSociety] = useState<{ id: string; slug: string; name: string } | null>(() =>
    societySlug ? null : readPinnedSociety(),
  );
  const [apartments, setApartments] = useState<ApartmentChoice[]>([]);
  const [apartmentsLoaded, setApartmentsLoaded] = useState(false);
  const [apartmentSearch, setApartmentSearch] = useState("");
  const [apartmentOpen, setApartmentOpen] = useState(false);
  const apartmentBoxRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);
  const [mode, setMode] = useState<"signin" | "forgot" | "first_password">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);
  const [ok, setOk] = useState(
    initialMode === "first_password"
      ? "Welcome! For your security, please set a new password before continuing."
      : "",
  );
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
    clearPinnedSociety();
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
      setTargetSociety(readPinnedSociety());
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

  useEffect(() => {
    if (societySlug || !apartmentsLoaded) return;
    const pinned = readPinnedSociety();
    if (!pinned) return;
    const reconciled = reconcilePinnedSociety(pinned, apartments);
    if (!reconciled) {
      clearPinnedSociety();
      setTargetSociety(null);
    } else if (reconciled.name !== pinned.name || reconciled.slug !== pinned.slug) {
      savePinnedSociety(reconciled);
      setTargetSociety(reconciled);
    }
  }, [societySlug, apartmentsLoaded, apartments]);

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
        void logSecurityEventClient({
          eventType: "password_reset_requested",
          societyId: targetSociety?.id ?? null,
          targetEmail: email.trim(),
          detail: "Password reset link requested",
        });
        setOk("If this email is registered, you’ll receive a password-reset link. Please check your inbox and spam folder.");
        return;
      }

      const rateCheck = await checkLoginRateLimit({ data: { email: email.trim() } }).catch(() => ({
        locked: false,
        retryAfterSec: 0,
      }));
      if (rateCheck.locked) {
        setError(`Too many failed attempts. Please wait ${Math.ceil(rateCheck.retryAfterSec / 60)} minute(s) before trying again.`);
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
          void logSecurityEventClient({
            eventType: "wrong_society_login",
            severity: "warn",
            societyId: resolvedTargetSociety?.id ?? societyId ?? null,
            targetEmail: email.trim(),
            detail: `Blocked login across society boundary (${resolvedTargetSociety?.id ?? "root"} vs ${societyId ?? "none"})`,
          });
          await signOut(getFirebaseAuth());
          clearSessionCache();
          setError(check.message);
          setRedirectUrl(check.redirectUrl);
          return;
        }
      }
      void logSecurityEventClient({
        eventType: "login_success",
        societyId: resolvedTargetSociety?.id ?? societyId ?? null,
        targetEmail: email.trim(),
        detail: `Signed in as ${role ?? "user"}`,
      });
      if (role !== "admin" && resolvedTargetSociety) {
        savePinnedSociety({
          id: resolvedTargetSociety.id,
          slug: resolvedTargetSociety.slug,
          name: formatSocietyName(resolvedTargetSociety.name),
        });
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
        void logSecurityEventClient({
          eventType: "login_failed",
          severity: "warn",
          societyId: targetSociety?.id ?? null,
          targetEmail: email.trim(),
          detail: "Invalid email or password login attempt",
        });
        setError("Incorrect login");
      } else {
        setError(msg.replace(/^Firebase:\s*/i, "") || "Something went wrong. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden bg-[#f1f5f9]">
      <SkylineIllustration />
      {/* PhonePe Classic Deep Navy Header */}
      <header className="relative z-10 rounded-b-[28px] bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] px-4 pb-16 pt-6 text-white shadow-md sm:px-6 sm:pb-20 sm:pt-8">
        <div className="mx-auto max-w-md">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:flex-nowrap sm:gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
              <div className="flex h-12 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-[3px] shadow-md sm:h-14 sm:w-[86px] sm:rounded-2xl sm:p-1">
                <BrandMark className="h-full w-full" />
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
              <span className="max-w-full shrink-0 truncate rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-sky-100 backdrop-blur-sm sm:max-w-[50%]">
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
      <div className="relative z-10 mx-auto -mt-10 w-full max-w-md px-3.5 pb-28 sm:px-4 sm:pb-32">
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
