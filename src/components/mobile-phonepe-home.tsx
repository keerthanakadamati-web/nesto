import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  BadgeCheck,
  Building2,
  DoorOpen,
  Files,
  HandCoins,
  History,
  Home,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  MessageSquare,
  PhoneCall,
  Receipt,
  Settings,
  UserRound,
  Users,
  Vote,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, PrimaryButton } from "@/components/app-ui";
import { BrandMark } from "@/components/brand-logo";
import { FestivalCelebrationModal } from "@/components/festival-celebration-modal";
import { NotificationBell } from "@/components/notification-bell";
import { FINANCE_PATHS } from "@/components/finance-tabs";
import { dismissFestivalModal, isFestivalModalDismissed } from "@/lib/festival-theme";
import { useFestivalTheme } from "@/lib/use-festival-theme";
import { formatSocietyName, monthName, rupees, shortDate } from "@/lib/format";
import {
  formatFlatStripBadge,
  loadMobileHomeSummary,
  type MobileHomeSummary,
} from "@/lib/mobile-home-summary";
import { isCommittee, roleLabel, type Role } from "@/lib/permissions";
import { usePortalMode } from "@/lib/portal-mode";
import { signOutEverything, useSessionRole } from "@/lib/session";
import { societyPath, stripSocietySlug, useActiveSocietySlug } from "@/lib/society-url";

export type PhonePeDestination =
  | "/societies"
  | "/license"
  | "/polls"
  | "/equipment"
  | "/directory"
  | "/gallery"
  | "/storage"
  | "/complaints"
  | "/documents"
  | "/owners"
  | "/tenants"
  | "/maintenance"
  | "/payments"
  | "/settings"
  | "/reports"
  | "/approvals"
  | "/dashboard"
  | "/my-flat"
  | "/expenses"
  | "/daily-expenses"
  | "/flats"
  | "/house-tax"
  | "/my-house-tax"
  | "/fund"
  | "/my-maintenance"
  | "/my-payments"
  | "/my-tenants"
  | "/announcements"
  | "/committee"
  | "/profile"
  | "/support"
  | "/demo";

type TileTone =
  | "navy"
  | "sky"
  | "emerald"
  | "indigo"
  | "sky-soft"
  | "amber-soft"
  | "emerald-soft"
  | "violet-soft"
  | "rose-circle"
  | "orange-circle"
  | "cyan-circle"
  | "teal-circle"
  | "blue-circle"
  | "slate-circle";

type PhonePeTile = {
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  to: PhonePeDestination;
  summaryView?: boolean;
  tone: TileTone;
  badgeCount?: number;
};

type PhonePeSection = {
  title: string;
  subtitle?: string;
  tiles: PhonePeTile[];
};

const TONE_CLASSES: Record<TileTone, string> = {
  navy: "rounded-2xl bg-[#13234a] text-white shadow-sm",
  sky: "rounded-2xl bg-sky-600 text-white shadow-sm",
  emerald: "rounded-2xl bg-emerald-600 text-white shadow-sm",
  indigo: "rounded-2xl bg-indigo-600 text-white shadow-sm",
  "sky-soft": "rounded-2xl bg-sky-50 text-sky-700 border border-sky-200",
  "amber-soft": "rounded-2xl bg-amber-50 text-amber-700 border border-amber-200",
  "emerald-soft": "rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200",
  "violet-soft": "rounded-2xl bg-violet-50 text-violet-700 border border-violet-200",
  "rose-circle": "rounded-full bg-rose-50 text-rose-600",
  "orange-circle": "rounded-full bg-orange-50 text-orange-600",
  "cyan-circle": "rounded-full bg-cyan-50 text-cyan-700",
  "teal-circle": "rounded-full bg-teal-50 text-teal-700",
  "blue-circle": "rounded-full bg-blue-50 text-blue-700",
  "slate-circle": "rounded-full bg-slate-100 text-slate-700",
};

const ROUTE_TITLES: Partial<Record<string, string>> = {
  "/dashboard": "Dashboard",
  "/my-flat": "My Flat",
  "/my-maintenance": "Maintenance & Receipts",
  "/my-payments": "My Payments",
  "/my-tenants": "My Tenants",
  "/maintenance": "Maintenance",
  "/payments": "Payments",
  "/house-tax": "House Tax Tracker",
  "/my-house-tax": "My House Tax",
  "/fund": "Finances & Fund",
  "/expenses": "Expenses",
  "/daily-expenses": "My Daily Expenses",
  "/reports": "Reports",
  "/approvals": "Proposals & Approvals",
  "/flats": "Flats & Residents",
  "/owners": "Owners",
  "/tenants": "Tenants",
  "/announcements": "Announcements",
  "/committee": "Managing Committee",
  "/complaints": "Complaints",
  "/documents": "Documents",
  "/directory": "Society Care",
  "/equipment": "Equipment & AMC",
  "/gallery": "Gallery",
  "/polls": "Polls & Voting",
  "/support": "Technical Support",
  "/societies": "All Societies",
  "/license": "Website Renewal",
  "/settings": "Settings",
  "/profile": "Profile",
};

function buildSections(
  role: Role,
  isTenantView: boolean,
  activeSlug: string | null,
  pendingComplaints = 0,
  houseTaxDueCount = 0,
): PhonePeSection[] {
  if (isTenantView) {
    return [
      {
        title: "Money & Bills",
        subtitle: "Tenant",
        tiles: [
          {
            label: "Maintenance & Receipts",
            shortLabel: "Maintenance",
            icon: HandCoins,
            to: "/my-maintenance",
            tone: "navy",
          },
        ],
      },
      {
        title: "Community & Flat Services",
        subtitle: "Active modules",
        tiles: [
          {
            label: "Announcements",
            shortLabel: "Notices",
            icon: Megaphone,
            to: "/announcements",
            tone: "rose-circle",
          },
        ],
      },
    ];
  }

  if (role === "admin" && !activeSlug) {
    return [
      {
        title: "Platform Controls",
        subtitle: "Super Admin",
        tiles: [
          {
            label: "Website Renewal",
            shortLabel: "License",
            icon: BadgeCheck,
            to: "/license",
            tone: "navy",
          },
          {
            label: "Client Billing & Receipts",
            shortLabel: "Billing",
            icon: Landmark,
            to: "/dashboard",
            summaryView: true,
            tone: "sky",
          },
          {
            label: "Role & Settings",
            shortLabel: "Settings",
            icon: Settings,
            to: "/settings",
            tone: "emerald",
          },
          {
            label: "Live Demo Preview",
            shortLabel: "Live Demo",
            icon: Building2,
            to: "/demo",
            tone: "indigo",
          },
        ],
      },
    ];
  }

  if (role === "admin" && activeSlug) {
    return [
      {
        title: "Accounts & Money",
        subtitle: "Society billing",
        tiles: [
          { label: "House Tax Tracker", shortLabel: "House Tax Tracker", icon: Building2, to: "/house-tax", tone: "navy", badgeCount: houseTaxDueCount },
          { label: "Finances", shortLabel: "Finances", icon: Landmark, to: "/fund", tone: "sky" },
          { label: "Documents", shortLabel: "Documents", icon: Files, to: "/documents", tone: "emerald" },
          { label: "All Societies", shortLabel: "Societies", icon: DoorOpen, to: "/societies", tone: "indigo" },
        ],
      },
      {
        title: "Society & Records",
        subtitle: "4 quick tools",
        tiles: [
          { label: "Flats & Residents", shortLabel: "Flats", icon: DoorOpen, to: "/flats", tone: "amber-soft" },
          { label: "Society Care", shortLabel: "Care", icon: PhoneCall, to: "/directory", tone: "sky-soft" },
          { label: "Equipment & AMC", shortLabel: "Equipment", icon: Wrench, to: "/equipment", tone: "violet-soft" },
          { label: "Technical Support", shortLabel: "Support", icon: LifeBuoy, to: "/support", tone: "emerald-soft" },
        ],
      },
      {
        title: "Community & Setup",
        subtitle: "Residents",
        tiles: [
          { label: "Announcements", shortLabel: "Notices", icon: Megaphone, to: "/announcements", tone: "rose-circle" },
          { label: "Complaints", shortLabel: "Complaints", icon: MessageSquare, to: "/complaints", tone: "orange-circle", badgeCount: pendingComplaints },
          { label: "Polls & Voting", shortLabel: "Polls", icon: Vote, to: "/polls", tone: "cyan-circle" },
          { label: "Settings", shortLabel: "Settings", icon: Settings, to: "/settings", tone: "slate-circle" },
        ],
      },
    ];
  }

  if (role === "treasurer") {
    return [
      {
        title: "Accounts & Money",
        subtitle: "Finance desk",
        tiles: [
          { label: "Finances", shortLabel: "Finances", icon: Landmark, to: "/fund", tone: "navy" },
          { label: "My Flat & Maintenance", shortLabel: "My Bills", icon: UserRound, to: "/my-maintenance", tone: "sky" },
          { label: "My Receipts", shortLabel: "My Receipts", icon: Receipt, to: "/my-payments", tone: "emerald" },
          { label: "My House Tax", shortLabel: "My House Tax", icon: Building2, to: "/my-house-tax", tone: "indigo", badgeCount: houseTaxDueCount },
        ],
      },
      {
        title: "Society & Records",
        subtitle: "4 quick tools",
        tiles: [
          { label: "Flats & Residents", shortLabel: "Flats", icon: DoorOpen, to: "/flats", tone: "amber-soft" },
          { label: "Documents", shortLabel: "Documents", icon: Files, to: "/documents", tone: "violet-soft" },
          { label: "Society Care", shortLabel: "Care", icon: PhoneCall, to: "/directory", tone: "sky-soft" },
          { label: "Equipment & AMC", shortLabel: "Equipment", icon: Wrench, to: "/equipment", tone: "emerald-soft" },
        ],
      },
      {
        title: "Community & Setup",
        subtitle: "Personal & ops",
        tiles: [
          { label: "My Daily Expenses", shortLabel: "Daily Exp", icon: Wallet, to: "/daily-expenses", tone: "blue-circle" },
          { label: "Announcements", shortLabel: "Notices", icon: Megaphone, to: "/announcements", tone: "rose-circle" },
          { label: "Complaints", shortLabel: "Complaints", icon: MessageSquare, to: "/complaints", tone: "orange-circle", badgeCount: pendingComplaints },
          { label: "Polls & Voting", shortLabel: "Polls", icon: Vote, to: "/polls", tone: "cyan-circle" },
          { label: "Managing Committee", shortLabel: "Committee", icon: Award, to: "/committee", tone: "teal-circle" },
          { label: "Settings", shortLabel: "Settings", icon: Settings, to: "/settings", tone: "slate-circle" },
        ],
      },
    ];
  }

  if (isCommittee(role)) {
    return [
      {
        title: "Accounts & Money",
        subtitle: "4 quick tools",
        tiles: [
          { label: "House Tax Tracker", shortLabel: "House Tax Tracker", icon: Building2, to: "/house-tax", tone: "navy" },
          { label: "Finances", shortLabel: "Finances", icon: Landmark, to: "/fund", tone: "sky" },
          { label: "My Flat & Maintenance", shortLabel: "My Bills", icon: UserRound, to: "/my-maintenance", tone: "emerald" },
          { label: "My Receipts", shortLabel: "My Receipts", icon: Receipt, to: "/my-payments", tone: "indigo" },
        ],
      },
      {
        title: "Flat & Society Records",
        subtitle: "4 quick tools",
        tiles: [
          { label: "My House Tax", shortLabel: "My House Tax", icon: Building2, to: "/my-house-tax", tone: "amber-soft", badgeCount: houseTaxDueCount },
          { label: "My Daily Expenses", shortLabel: "Daily Exp", icon: Wallet, to: "/daily-expenses", tone: "violet-soft" },
          { label: "Flats & Residents", shortLabel: "Flats", icon: DoorOpen, to: "/flats", tone: "sky-soft" },
          { label: "Documents", shortLabel: "Documents", icon: Files, to: "/documents", tone: "emerald-soft" },
        ],
      },
      {
        title: "Care & Governance",
        subtitle: "Services",
        tiles: [
          { label: "Society Care", shortLabel: "Care", icon: PhoneCall, to: "/directory", tone: "teal-circle" },
          { label: "Equipment & AMC", shortLabel: "Equipment", icon: Wrench, to: "/equipment", tone: "cyan-circle" },
          { label: "Managing Committee", shortLabel: "Committee", icon: Award, to: "/committee", tone: "blue-circle" },
          { label: "Technical Support", shortLabel: "Support", icon: LifeBuoy, to: "/support", tone: "emerald-soft" },
        ],
      },
      {
        title: "Community & Setup",
        subtitle: "Residents",
        tiles: [
          { label: "Announcements", shortLabel: "Notices", icon: Megaphone, to: "/announcements", tone: "rose-circle" },
          { label: "Complaints", shortLabel: "Complaints", icon: MessageSquare, to: "/complaints", tone: "orange-circle", badgeCount: pendingComplaints },
          { label: "Polls & Voting", shortLabel: "Polls", icon: Vote, to: "/polls", tone: "cyan-circle" },
          { label: "Settings", shortLabel: "Settings", icon: Settings, to: "/settings", tone: "slate-circle" },
        ],
      },
    ];
  }

  return [
    {
      title: "My Bills & Records",
      subtitle: "Flat & tax",
      tiles: [
        { label: "House Tax", shortLabel: "House Tax", icon: Building2, to: "/house-tax", tone: "navy", badgeCount: houseTaxDueCount },
        { label: "My Payments", shortLabel: "Receipts", icon: Receipt, to: "/my-payments", tone: "sky" },
        { label: "My Daily Expenses", shortLabel: "Daily Exp", icon: Wallet, to: "/daily-expenses", tone: "emerald" },
        { label: "Tenants", shortLabel: "Tenants", icon: Users, to: "/my-tenants", tone: "indigo" },
        { label: "Documents", shortLabel: "Documents", icon: Files, to: "/documents", tone: "sky-soft" },
      ],
    },
    {
      title: "Community & Care",
      subtitle: "Apartment",
      tiles: [
        { label: "Complaints", shortLabel: "Complaints", icon: MessageSquare, to: "/complaints", tone: "orange-circle", badgeCount: pendingComplaints },
        { label: "Polls & Voting", shortLabel: "Polls", icon: Vote, to: "/polls", tone: "cyan-circle" },
        { label: "Managing Committee", shortLabel: "Committee", icon: Award, to: "/committee", tone: "blue-circle" },
        { label: "Society Care", shortLabel: "Care", icon: PhoneCall, to: "/directory", tone: "teal-circle" },
        { label: "Equipment & AMC", shortLabel: "Equipment", icon: Wrench, to: "/equipment", tone: "violet-soft" },
        { label: "Settings", shortLabel: "Settings", icon: Settings, to: "/profile", tone: "slate-circle" },
      ],
    },
  ];
}

function usePhonePeShellState() {
  const { role, loading, name, userId, societyId, societyName } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const { pathname: rawPathname, searchStr } = useLocation();
  const pathname = stripSocietySlug(rawPathname, activeSlug);
  const navigate = useNavigate();

  const [loggingOut, setLoggingOut] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [tenantPickOpen, setTenantPickOpen] = useState(false);
  const [summary, setSummary] = useState<MobileHomeSummary | null>(null);

  const shellLoading = loading || (role === "resident" && portal.loading);
  const isTenantView = role === "resident" && !portal.loading && portal.mode === "tenant";
  const isSummaryView = new URLSearchParams(searchStr).get("view") === "summary";
  const home: PhonePeDestination = isCommittee(role)
    ? "/dashboard"
    : isTenantView
      ? "/my-maintenance"
      : "/my-flat";
  const isHome = pathname === home && !isSummaryView;

  useEffect(() => {
    if (shellLoading || !userId) return;
    let active = true;
    const refresh = () => {
      void loadMobileHomeSummary({
        userId,
        role,
        societyId,
        isTenantView,
        tenantFlatId: portal.activeTenantFlatId,
      }).then((data) => {
        if (active) setSummary(data);
      });
    };
    refresh();
    window.addEventListener("payments-changed", refresh);
    window.addEventListener("approvals-changed", refresh);
    window.addEventListener("registrations-changed", refresh);
    window.addEventListener("complaints-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("payments-changed", refresh);
      window.removeEventListener("approvals-changed", refresh);
      window.removeEventListener("registrations-changed", refresh);
      window.removeEventListener("complaints-changed", refresh);
    };
  }, [shellLoading, userId, role, societyId, isTenantView, portal.activeTenantFlatId]);

  return {
    role,
    loading: shellLoading,
    userId,
    name,
    societyId,
    societyName,
    portal,
    activeSlug,
    pathname,
    navigate,
    loggingOut,
    setLoggingOut,
    pinOpen,
    setPinOpen,
    pinInput,
    setPinInput,
    pinError,
    setPinError,
    tenantPickOpen,
    setTenantPickOpen,
    summary,
    isTenantView,
    isSummaryView,
    home,
    isHome,
  };
}

export function PhonePeBottomNav() {
  const { role, loading, activeSlug, pathname, summary, isTenantView, isSummaryView } =
    usePhonePeShellState();

  type BottomTab = {
    label: string;
    icon: LucideIcon;
    to: PhonePeDestination;
    summaryView?: boolean;
    active: boolean;
    badgeCount?: number;
  };

  const bottomTabs: BottomTab[] = loading
    ? []
    : isTenantView
      ? [
          {
            label: "Bills",
            icon: HandCoins,
            to: "/my-maintenance",
            active: pathname === "/my-maintenance",
          },
          {
            label: "Receipts",
            icon: Receipt,
            to: "/my-payments",
            active: pathname === "/my-payments",
          },
          {
            label: "Notices",
            icon: Megaphone,
            to: "/announcements",
            active: pathname === "/announcements",
          },
        ]
      : role === "admin" && !activeSlug
        ? [
            {
              label: "Home",
              icon: Home,
              to: "/dashboard",
              active: pathname === "/dashboard" && !isSummaryView,
            },
            {
              label: "Overview",
              icon: LayoutDashboard,
              to: "/dashboard",
              summaryView: true,
              active: pathname === "/dashboard" && isSummaryView,
            },
            {
              label: "Societies",
              icon: Building2,
              to: "/societies",
              active: pathname === "/societies",
            },
            {
              label: "Support",
              icon: LifeBuoy,
              to: "/support",
              active: pathname === "/support",
              badgeCount: summary?.adminPlatform?.openSupportCount ?? 0,
            },
          ]
        : isCommittee(role)
          ? [
              {
                label: "Home",
                icon: Home,
                to: "/dashboard",
                active: pathname === "/dashboard" && !isSummaryView,
              },
              {
                label: "Dashboard",
                icon: LayoutDashboard,
                to: "/dashboard",
                summaryView: true,
                active: pathname === "/dashboard" && isSummaryView,
              },
              {
                label: "Maintenance",
                icon: HandCoins,
                to: "/maintenance",
                active: pathname === "/maintenance",
              },
              {
                label: "Approvals",
                icon: History,
                to: "/approvals",
                active: pathname === "/approvals",
                badgeCount: summary?.pendingApprovals ?? 0,
              },
            ]
          : [
              {
                label: "Home",
                icon: Home,
                to: "/my-flat",
                active: pathname === "/my-flat" && !isSummaryView,
              },
              {
                label: "My Flat",
                icon: LayoutDashboard,
                to: "/my-flat",
                summaryView: true,
                active: pathname === "/my-flat" && isSummaryView,
              },
              {
                label: "Pay Bills",
                icon: HandCoins,
                to: "/my-maintenance",
                active: pathname === "/my-maintenance" || pathname === "/my-payments",
              },
              {
                label: "Notices",
                icon: Megaphone,
                to: "/announcements",
                active: pathname === "/announcements",
              },
            ];

  if (!bottomTabs.length) return null;

  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-6px_20px_rgba(15,23,42,0.08)] backdrop-blur-md md:sticky md:bottom-4 md:mx-auto md:mt-4 md:w-full md:max-w-md md:rounded-2xl md:border md:border-slate-200/90 md:px-2 md:py-1.5 md:shadow-lg"
    >
      <div
        className={`mx-auto grid max-w-md gap-1 ${
          bottomTabs.length === 2
            ? "grid-cols-2"
            : bottomTabs.length === 3
              ? "grid-cols-3"
              : "grid-cols-4"
        }`}
      >
        {bottomTabs.map(({ label, icon: Icon, to, summaryView, active, badgeCount }) => (
          <Link
            key={label}
            to={societyPath(to, activeSlug) as never}
            search={(summaryView ? { view: "summary" } : { view: undefined }) as never}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition-colors ${
              active
                ? "bg-sky-50 text-[#13234a]"
                : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            }`}
          >
            <span className="relative flex items-center justify-center">
              <Icon className={`size-5 ${active ? "text-sky-600" : ""}`} />
              {badgeCount && badgeCount > 0 ? (
                <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-white bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                  {badgeCount > 9 ? "9+" : badgeCount}
                </span>
              ) : null}
            </span>
            <span className="leading-none">{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function MobilePhonePeHeader() {
  const {
    role,
    loading,
    userId,
    name,
    societyId,
    societyName,
    portal,
    activeSlug,
    pathname,
    navigate,
    loggingOut,
    setLoggingOut,
    pinOpen,
    setPinOpen,
    pinInput,
    setPinInput,
    pinError,
    setPinError,
    tenantPickOpen,
    setTenantPickOpen,
    summary,
    isTenantView,
    isSummaryView,
    home,
    isHome,
  } = usePhonePeShellState();

  function enterTenantView() {
    if (portal.rentedFlats.length > 1) {
      setTenantPickOpen(true);
      return;
    }
    portal.switchToTenant();
    void navigate({
      to: societyPath("/my-maintenance", activeSlug) as never,
      replace: true,
    });
  }

  const { activeFestival, loading: festivalLoading } = useFestivalTheme();
  const [festivalDismissedTick, setFestivalDismissedTick] = useState(0);
  const currentFestival = !loading && !festivalLoading ? activeFestival : null;
  const showFestivalModal = Boolean(
    isHome &&
      userId &&
      currentFestival &&
      pathname !== "/pilot-terms" &&
      festivalDismissedTick >= 0 &&
      !isFestivalModalDismissed(userId, currentFestival.key),
  );

  const sections = buildSections(
    role,
    isTenantView,
    activeSlug,
    summary?.pendingComplaints ?? 0,
    summary?.houseTaxDueCount ?? 0,
  );

  const initials = (isTenantView ? "TN" : name || "SC")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "SC";

  async function logout() {
    setLoggingOut(true);
    const targetSlug = activeSlug;
    try {
      await signOutEverything({ skipSessionEvent: true });
      const authUrl = targetSlug ? `/auth?society=${encodeURIComponent(targetSlug)}` : "/auth";
      window.location.replace(authUrl);
    } catch {
      setLoggingOut(false);
    }
  }

  const pageTitle = isSummaryView
    ? isCommittee(role)
      ? "Dashboard"
      : "My Flat"
    : pathname === "/house-tax" && !isCommittee(role)
      ? "House Tax"
      : pathname === "/my-payments" && isTenantView
        ? "Receipts"
        : (ROUTE_TITLES[pathname] ?? "SadanCloud");
  const isPlatformAdminHome = role === "admin" && !activeSlug && !isTenantView;
  const adminStats = summary?.adminPlatform ?? null;
  const adminLicenseWarning = Boolean(
    adminStats && adminStats.licenseDaysLeft !== null && adminStats.licenseDaysLeft <= 30,
  );
  const adminNeedsAttention = Boolean(
    adminStats && (adminStats.openSupportCount > 0 || adminLicenseWarning),
  );
  const quickActionTo: PhonePeDestination = isCommittee(role) ? "/maintenance" : "/my-maintenance";
  const monthShort = summary ? monthName(summary.month).split(" ")[0]?.slice(0, 3) ?? "Due" : "Due";
  const dueDateShort = summary?.dueDate ? shortDate(summary.dueDate).slice(0, 6) : null;
  const hasDue = Boolean(summary?.hasFlat && summary.status === "due");
  const isSettled = Boolean(summary?.hasFlat && summary.status === "paid");
  const trimmedName = name?.trim();
  const welcomeTitle = loading
    ? "SadanCloud"
    : isTenantView
      ? "Welcome, Tenant"
      : trimmedName
        ? `Welcome, ${trimmedName}`
        : "Welcome back";

  return (
    <div>
      {isHome ? (
        <div className={`bg-[#f1f5f9] md:px-10 md:pt-6 ${isTenantView ? "pb-1" : "pb-4"}`}>
          <div className="mx-auto max-w-5xl">
            {/* PhonePe Classic Deep Navy Header (or Active Festival Header) + Due-Balance Strip */}
            <header
              style={currentFestival ? { background: currentFestival.headerGradient } : undefined}
              className="relative overflow-hidden rounded-b-3xl bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] px-4 pb-4 pt-3.5 text-white shadow-md transition-colors duration-500 md:rounded-3xl md:p-6"
            >
            {currentFestival ? (
              <div className="pointer-events-none absolute inset-0 overflow-hidden select-none" aria-hidden="true">
                <span className="absolute right-24 top-1 text-2xl opacity-30 sm:right-32 sm:text-3xl">
                  {currentFestival.decorEmojis[0]}
                </span>
                <span className="absolute right-12 top-11 text-base opacity-35 sm:right-20 sm:text-lg">
                  {currentFestival.decorEmojis[1]}
                </span>
                <span className="absolute right-44 top-2 hidden text-lg opacity-25 sm:inline">
                  {currentFestival.decorEmojis[2]}
                </span>
              </div>
            ) : null}
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div className="flex h-12 w-[68px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-[3px] shadow-sm sm:h-14 sm:w-20 sm:p-1">
                  <BrandMark className="h-full w-full" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold uppercase tracking-wide text-sky-200">
                    SadanCloud
                  </div>
                  <div className="truncate text-xs font-medium text-white/90 sm:text-sm">
                    {loading
                      ? societyName
                        ? formatSocietyName(societyName)
                        : "Loading portal…"
                      : societyName && role !== "admin"
                        ? `${formatSocietyName(societyName)} • ${isTenantView ? "Tenant" : roleLabel(role)}`
                        : isTenantView
                          ? "Tenant View"
                          : roleLabel(role)}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <NotificationBell className="size-9 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white [&_svg]:size-5 sm:size-10" />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={loggingOut}
                  onClick={logout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="size-9 rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white [&_svg]:size-6 sm:size-10 sm:[&_svg]:size-7"
                >
                  <svg className="size-6 sm:size-7" viewBox="1 2 22 20" aria-hidden="true">
                    {/* Crisp white house frame with open doorway on right */}
                    <path
                      fill="#ffffff"
                      d="M8 3.2 1.8 8.6v1.4h1.6V19.6a1 1 0 0 0 1 1h5.8v-2H5.4V9.0L8 6.7l2.8 2.5V11h2V8.6L8 3.2Z"
                    />
                    {/* Warm amber person actively stepping out of home */}
                    <circle cx="16.8" cy="7.2" r="2.05" fill="#fbbf24" />
                    <path
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="2.35"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M16.2 9.8 15.2 14.5M12.2 13.3l3.6-2 3.8 1.9M15.2 14.5l-3.4 3.1-.4 2.8M15.2 14.5l3.3 2.2 1.5 3.7"
                    />
                  </svg>
                </Button>
              </div>
            </div>

            {!loading && (
              <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex min-w-0 items-center gap-2 text-base font-extrabold tracking-tight text-white sm:text-lg">
                  <span className="truncate">{welcomeTitle}</span>
                  <span
                    className="animate-hi-five inline-flex shrink-0 text-lg leading-none"
                    role="img"
                    aria-label="Hi-five"
                  >
                    ✋
                  </span>
                </div>
                {currentFestival ? (
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm ${currentFestival.pillClass}`}
                  >
                    {currentFestival.badgeText}
                  </span>
                ) : null}
              </div>
            )}

            {/* Due-Balance / Platform Overview Strip */}
            {!loading && (
              <>
                <div className="mt-3.5 flex items-center justify-between gap-3 rounded-2xl border border-white/20 bg-gradient-to-r from-white/15 to-sky-400/15 p-3 backdrop-blur-sm">
                  {isPlatformAdminHome ? (
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-10 min-w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-white/25 bg-white/15 px-2">
                        <span className="text-[8px] font-semibold uppercase tracking-wider text-sky-200 leading-none">
                          Admin
                        </span>
                        <span className="mt-0.5 whitespace-nowrap text-xs font-extrabold text-white leading-none">
                          {adminStats ? `${adminStats.societiesCount} Soc` : "SA"}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-200">
                          <span className="truncate">Platform Overview</span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                              adminStats?.licenseDaysLeft === null || adminStats?.licenseDaysLeft === undefined
                                ? "border-sky-300/40 bg-sky-400/20 text-sky-200"
                                : adminStats.licenseDaysLeft < 0
                                  ? "border-rose-300/40 bg-rose-400/20 text-rose-200"
                                  : adminStats.licenseDaysLeft <= 30
                                    ? "border-amber-300/40 bg-amber-400/20 text-amber-200"
                                    : "border-emerald-300/40 bg-emerald-400/20 text-emerald-200"
                            }`}
                          >
                            {adminStats?.licenseDaysLeft === null || adminStats?.licenseDaysLeft === undefined
                              ? "License"
                              : adminStats.licenseDaysLeft < 0
                                ? "Expired"
                                : `${adminStats.licenseDaysLeft}d left`}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-base font-extrabold tracking-tight text-white leading-tight sm:text-lg">
                            {adminStats
                              ? `${adminStats.societiesCount} ${adminStats.societiesCount === 1 ? "Society" : "Societies"} · ${adminStats.openSupportCount} Open`
                              : "Checking platform…"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : summary?.hasFlat ? (
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-10 min-w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-white/25 bg-white/15 px-2">
                        <span className="text-[8px] font-semibold uppercase tracking-wider text-sky-200 leading-none">
                          Flat
                        </span>
                        <span className="mt-0.5 whitespace-nowrap text-xs font-extrabold text-white leading-none">
                          {formatFlatStripBadge(summary.primaryFlatNumber, summary.flatCount)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-200">
                          <span className="truncate">
                            {summary.flatCount > 1 ? "My Flats Due" : "My Flat Due"}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                              hasDue
                                ? "border-amber-300/40 bg-amber-400/20 text-amber-200"
                                : "border-emerald-300/40 bg-emerald-400/20 text-emerald-200"
                            }`}
                          >
                            {hasDue ? `Due · ${monthShort}` : "Paid ✓"}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-baseline gap-2">
                          <span className="text-lg font-extrabold tracking-tight text-white leading-tight">
                            {rupees(summary.totalOutstanding)}
                          </span>
                          <span className="truncate text-[11px] text-sky-200">
                            {hasDue
                              ? dueDateShort
                                ? `Due by ${dueDateShort}`
                                : "Pending payment"
                              : summary.totalCredit > 0
                                ? `Credit ${rupees(summary.totalCredit)}`
                                : `Settled for ${monthShort}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-sky-300/40 bg-sky-500/30 text-xs font-bold text-white">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {isTenantView ? "Tenant Portal" : (name ?? "Welcome back")}
                        </div>
                        <div className="truncate text-[11px] text-sky-200">
                          {summary === null ? "Checking flat balance…" : "Your Society's Digital Home"}
                        </div>
                      </div>
                    </div>
                  )}

                  {isPlatformAdminHome ? (
                    <Button
                      asChild
                      size="sm"
                      className={`h-9 shrink-0 rounded-xl px-3 text-xs font-extrabold shadow-sm ${
                        adminNeedsAttention
                          ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                          : "bg-sky-500 font-bold text-white hover:bg-sky-400"
                      }`}
                    >
                      <Link to="/societies">Societies →</Link>
                    </Button>
                  ) : hasDue ? (
                    <Button
                      asChild
                      size="sm"
                      className="h-9 shrink-0 rounded-xl bg-amber-400 px-3 text-xs font-extrabold text-slate-950 shadow-sm hover:bg-amber-300"
                    >
                      <Link to={societyPath("/my-maintenance", activeSlug) as never}>
                        Pay Due →
                      </Link>
                    </Button>
                  ) : isSettled ? (
                    <Button
                      asChild
                      size="sm"
                      className="h-9 shrink-0 rounded-xl bg-sky-500 px-3 text-xs font-bold text-white hover:bg-sky-400"
                    >
                      <Link
                        to={societyPath("/my-payments", activeSlug) as never}
                      >
                        Receipts →
                      </Link>
                    </Button>
                  ) : (
                    <Button
                      asChild
                      size="sm"
                      className="h-9 shrink-0 rounded-xl bg-sky-500 px-3 text-xs font-bold text-white hover:bg-sky-400"
                    >
                      <Link to={societyPath(quickActionTo, activeSlug) as never}>Bills →</Link>
                    </Button>
                  )}
                </div>

                {/* Secondary Context Strip: Fund / Approvals or Owner–Tenant Switcher */}
                <div className="mt-2.5 flex items-center justify-between gap-2 px-0.5 text-[11px] text-sky-100/90">
                  {isPlatformAdminHome ? (
                    <>
                      <span className="truncate">
                        Website License:{" "}
                        <strong className="text-white">
                          {adminStats?.licenseExpiresOn ? `Valid till ${adminStats.licenseExpiresOn}` : "Not set"}
                        </strong>
                      </span>
                      <span className="shrink-0 text-sky-200">
                        {summary?.month ? monthName(summary.month) : "Platform Admin"}
                      </span>
                    </>
                  ) : isCommittee(role) && !isTenantView && societyId ? (
                    <>
                      <span className="truncate">
                        Society Fund:{" "}
                        <strong className="text-white">
                          {summary?.societyFundBalance !== null && summary?.societyFundBalance !== undefined
                            ? rupees(summary.societyFundBalance)
                            : "—"}
                        </strong>
                      </span>
                      {portal.isTenantEligible ? (
                        <button
                          type="button"
                          onClick={enterTenantView}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-white/25"
                        >
                          <KeyRound className="size-3" />
                          Tenant View
                        </button>
                      ) : (
                        <span className="shrink-0 text-sky-200">
                          {summary?.month ? monthName(summary.month) : "Society Portal"}
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="truncate">
                        {isTenantView
                          ? "Tenant Mode · Owner records hidden"
                          : name
                            ? `${name} · Verified Portal`
                            : "Verified Portal"}
                      </span>
                      {portal.isTenantEligible ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (isTenantView) {
                              setPinInput("");
                              setPinError("");
                              setPinOpen(true);
                            } else {
                              enterTenantView();
                            }
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-white/25"
                        >
                          <KeyRound className="size-3" />
                          {isTenantView ? "Owner PIN" : "Tenant View"}
                        </button>
                      ) : summary?.totalCredit ? (
                        <span className="shrink-0">
                          Advance: <strong className="text-white">{rupees(summary.totalCredit)}</strong>
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            )}
          </header>

          {/* PhonePe Classic Grouped 4-Column Icon Sections (omitted in Tenant Mode; Bottom Nav handles Bills & Notices) */}
          {!loading && !isTenantView && (
            <nav aria-label="Quick services" className="space-y-3.5 px-3 pt-3.5 sm:space-y-4 md:px-0 md:pt-5">
              {sections.map((section) => (
                <section
                  key={section.title}
                  className="rounded-2xl border border-slate-200/80 bg-white px-3.5 py-4 shadow-sm sm:p-5"
                >
                  <div className="mb-3.5 flex items-center justify-between gap-2 px-1">
                    <h2 className="text-[13px] font-bold text-slate-800 sm:text-sm">{section.title}</h2>
                    {section.subtitle ? (
                      <span className="text-[11px] font-semibold text-slate-500 sm:text-xs">{section.subtitle}</span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center sm:gap-3">
                    {section.tiles.map(({ label, shortLabel, icon: Icon, to, summaryView, tone, badgeCount }) => {
                      const active =
                        (pathname === to && (summaryView ? isSummaryView : !isSummaryView)) ||
                        (to === "/fund" && FINANCE_PATHS.includes(pathname));
                      return (
                        <Link
                          key={label}
                          to={societyPath(to, activeSlug) as never}
                          search={(summaryView ? { view: "summary" } : undefined) as never}
                          aria-label={label}
                          className={`flex flex-col items-center gap-2 rounded-2xl px-1 py-2 transition-transform active:scale-95 sm:p-3 ${
                            active ? "bg-sky-50 ring-1 ring-sky-200" : "hover:bg-slate-50"
                          }`}
                        >
                          <div
                            className={`relative flex size-14 items-center justify-center sm:size-16 ${TONE_CLASSES[tone]}`}
                          >
                            <Icon className="size-6 sm:size-7" />
                            {badgeCount && badgeCount > 0 ? (
                              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 px-1 text-[10px] font-extrabold text-white shadow-xs">
                                {badgeCount > 9 ? "9+" : badgeCount}
                              </span>
                            ) : null}
                          </div>
                          <span className="line-clamp-2 text-xs font-semibold leading-snug text-slate-700 sm:text-[13px]">
                            {shortLabel}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
            </nav>
          )}
          </div>
        </div>
      ) : (
        /* Compact Sub-Page Header (One-Tap Return to Icon Home on Mobile & Desktop) */
        <header
          style={currentFestival ? { background: currentFestival.headerGradient } : undefined}
          className="sticky top-0 z-20 bg-[#13234a] px-3 text-white shadow-sm md:px-6"
        >
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-9 gap-1 rounded-xl px-2 text-white hover:bg-white/15 hover:text-white"
            >
              <Link
                to={societyPath(home, activeSlug) as never}
                search={{ view: undefined } as never}
                aria-label="Back to Home"
              >
                <ArrowLeft className="size-4" />
                <span className="text-xs font-semibold">Home</span>
              </Link>
            </Button>
            <div className="min-w-0 flex-1 text-center">
              <div className="truncate text-sm font-bold leading-tight">{pageTitle}</div>
            </div>
            <NotificationBell className="size-9 rounded-full bg-white/10 text-white hover:bg-white/20 hover:text-white" />
          </div>
        </header>
      )}

      {tenantPickOpen ? (
        <Modal title="Choose flat for Tenant Mode" onClose={() => setTenantPickOpen(false)}>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              You have multiple rented flats. Pick which flat to open in Tenant Mode (other rented and owner flats stay hidden):
            </p>
            <div className="space-y-2">
              {portal.rentedFlats.map((rf) => {
                const isDefault = rf.id === portal.activeTenantFlatId;
                return (
                  <button
                    key={rf.id}
                    type="button"
                    onClick={() => {
                      portal.switchToTenant(rf.id);
                      setTenantPickOpen(false);
                      void navigate({
                        to: societyPath("/my-maintenance", activeSlug) as never,
                        replace: true,
                      });
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                      isDefault
                        ? "border-[#13234a] bg-sky-50 ring-2 ring-[#13234a]/20"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#13234a]">Flat {rf.flatNumber}</p>
                      <p className="truncate text-xs text-slate-600">
                        Tenant: {rf.tenantName ?? "Assigned tenant"}
                      </p>
                    </div>
                    {isDefault ? (
                      <span className="shrink-0 rounded-full bg-[#13234a] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                        Active
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Want both tenants to log in independently at the same time? Create an isolated tenant login per flat under Tenants (or ask the President/Admin under Flats &amp; Residents → Manage login).
            </p>
          </div>
        </Modal>
      ) : null}

      {pinOpen ? (
        <Modal title="Switch to Owner view" onClose={() => setPinOpen(false)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!portal.verifyAndSwitchToOwner(pinInput)) {
                setPinError("Incorrect Owner PIN.");
                return;
              }
              setPinOpen(false);
              void navigate({ to: societyPath("/my-flat", activeSlug) as never, replace: true });
            }}
          >
            <Field
              label="Enter 4-digit Owner PIN"
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              required
              value={pinInput}
              onChange={(e) => {
                setPinError("");
                setPinInput(e.target.value.replace(/\D/g, "").slice(0, 4));
              }}
            />
            {pinError ? <Notice tone="error">{pinError}</Notice> : null}
            <PrimaryButton type="submit" className="w-full">
              Unlock Owner view
            </PrimaryButton>
          </form>
        </Modal>
      ) : null}

      {showFestivalModal && currentFestival ? (
        <FestivalCelebrationModal
          festival={currentFestival}
          societyName={societyName}
          onClose={() => {
            dismissFestivalModal(userId, currentFestival.key);
            setFestivalDismissedTick((t) => t + 1);
          }}
        />
      ) : null}
    </div>
  );
}
