import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { VoiceAssistant } from "@/components/voice-assistant";
import { useEffect, useState, type ReactNode } from "react";
import { LayoutDashboard, Users, DoorOpen, UserRound, Megaphone, HandCoins, CreditCard, Receipt, MessageSquare, Files, LogOut, Menu, X, Landmark, History, Settings, PanelLeftClose, PanelLeftOpen, Images, HardDrive, PhoneCall, Vote, BadgeCheck, LifeBuoy, KeyRound, Wallet, Building2, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Modal, Notice, PrimaryButton } from "@/components/app-ui";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { useSessionRole, signOutEverything } from "@/lib/session";
import { usePortalMode } from "@/lib/portal-mode";
import { isCommittee, roleLabel } from "@/lib/permissions";
import { ApprovalNotification } from "@/components/approval-notification";
import { ComplaintNotification } from "@/components/complaint-notification";
import { NotificationBell } from "@/components/notification-bell";
import { ReminderAlert } from "@/components/reminder-alert";
import { LicenseGate } from "@/components/license-gate";
import { FinanceTabs, FINANCE_PATHS } from "@/components/finance-tabs";
import { HelpTabs, HELP_PATHS } from "@/components/help-tabs";
import { BrandLogo, BrandMark } from "@/components/brand-logo";
import { formatSocietyName } from "@/lib/format";
import { settingsDestination } from "@/lib/settings-access";
import { societyPath, stripSocietySlug, useActiveSocietySlug } from "@/lib/society-url";

type Destination = "/societies" | "/license" | "/polls" | "/equipment" | "/directory" | "/gallery" | "/storage" | "/complaints" | "/documents" | "/owners" | "/tenants" | "/maintenance" | "/payments" | "/settings" | "/reports" | "/approvals" | "/dashboard" | "/my-flat" | "/expenses" | "/daily-expenses" | "/flats" | "/house-tax" | "/fund" | "/my-maintenance" | "/my-payments" | "/my-tenants" | "/announcements" | "/profile" | "/support" | "/demo";
type MenuItem = { label: string; icon: LucideIcon; to?: Destination | undefined };

function Navigation() {
  const { role, loading, name, societyName } = useSessionRole();
  const portal = usePortalMode();
  const isTenantView = role === "resident" && portal.mode === "tenant";
  const activeSlug = useActiveSocietySlug();
  const { pathname: rawPathname } = useLocation();
  const pathname = stripSocietySlug(rawPathname, activeSlug);
  const navigate = useNavigate();
  const { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const [loggingOut, setLoggingOut] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const home: Destination = isCommittee(role) ? "/dashboard" : isTenantView ? "/my-maintenance" : "/my-flat";
  const items: MenuItem[] = isTenantView ? [
    { label: "Maintenance & Receipts", icon: HandCoins, to: "/my-maintenance" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
  ] : role === "admin" ? (
    activeSlug ? [
      { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard" },
      { label: "Flats & Residents", icon: DoorOpen, to: "/flats" },
      { label: "House Tax", icon: Building2, to: "/house-tax" },
      { label: "Announcements", icon: Megaphone, to: "/announcements" },
      { label: "Maintenance", icon: HandCoins, to: "/maintenance" },
      { label: "Finances", icon: Landmark, to: "/fund" },
      { label: "Complaints", icon: MessageSquare, to: "/complaints" },
      { label: "Documents", icon: Files, to: "/documents" },
      { label: "Society Care", icon: PhoneCall, to: "/directory" },
      { label: "Polls & Voting", icon: Vote, to: "/polls" },
      { label: "Proposals / History", icon: History, to: "/approvals" },
      { label: "Technical Support", icon: LifeBuoy, to: "/support" },
      { label: "All Societies", icon: Building2, to: "/societies" },
    ] : [
      { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard" },
      { label: "Technical Support", icon: LifeBuoy, to: "/support" },
      { label: "Website Renewal", icon: BadgeCheck, to: "/license" },
    ]
  ) : role === "treasurer" ? [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "My Flat & Maintenance", icon: UserRound, to: "/my-maintenance" },
    { label: "My Daily Expenses", icon: Wallet, to: "/daily-expenses" },
    { label: "Flats & Residents", icon: DoorOpen, to: "/flats" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
    { label: "Maintenance", icon: HandCoins, to: "/maintenance" },
    { label: "Finances", icon: Landmark, to: "/fund" },
    { label: "Complaints", icon: MessageSquare, to: "/complaints" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Proposals / History", icon: History, to: "/approvals" },
    { label: "Society Care", icon: PhoneCall, to: "/directory" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
  ] : isCommittee(role) ? [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "My Flat & Maintenance", icon: UserRound, to: "/my-maintenance" },
    { label: "My Daily Expenses", icon: Wallet, to: "/daily-expenses" },
    { label: "Flats & Residents", icon: DoorOpen, to: "/flats" },
    { label: "House Tax", icon: Building2, to: "/house-tax" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
    { label: "Maintenance", icon: HandCoins, to: "/maintenance" },
    { label: "Finances", icon: Landmark, to: "/fund" },
    { label: "Complaints", icon: MessageSquare, to: "/complaints" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Society Care", icon: PhoneCall, to: "/directory" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
    { label: "Proposals / History", icon: History, to: "/approvals" },
    { label: "Technical Support", icon: LifeBuoy, to: "/support" },
  ] : [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "Maintenance", icon: HandCoins, to: "/my-maintenance" },
    { label: "My Daily Expenses", icon: Wallet, to: "/daily-expenses" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
    { label: "Tenants", icon: Users, to: "/my-tenants" },
    { label: "Complaints", icon: MessageSquare, to: "/complaints" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Society Care", icon: PhoneCall, to: "/directory" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
  ];

  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);

  async function logout() {
    setLoggingOut(true);
    const targetSlug = activeSlug;
    try {
      await signOutEverything({ skipSessionEvent: true });
      setOpenMobile(false);
      const authUrl = targetSlug ? `/auth?society=${encodeURIComponent(targetSlug)}` : "/auth";
      window.location.replace(authUrl);
    } catch {
      setLoggingOut(false);
    }
  }

  return (
    <Sidebar collapsible="icon" aria-label="Main navigation">
      <SidebarHeader className="border-b border-sidebar-border px-1 py-2">
        <div className="flex min-h-14 items-center justify-center group-data-[collapsible=icon]:px-0">
          <BrandMark className="hidden size-10 group-data-[collapsible=icon]:block" />
          <div className="logo-3d-sparkle group-data-[collapsible=icon]:hidden">
            <BrandLogo sparkle className="h-24 w-auto" />
          </div>
          {isMobile && <Button variant="ghost" size="icon" className="ml-auto shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Close menu" onClick={() => setOpenMobile(false)}><X /></Button>}
        </div>
        {!loading && societyName && role !== "admin" ? (
          <p
            className="mt-1.5 w-full break-words rounded-lg bg-sidebar-accent/70 px-2.5 py-1.5 text-center text-xs font-semibold uppercase leading-snug tracking-wide text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden"
            title={formatSocietyName(societyName)}
          >
            {formatSocietyName(societyName)}
          </p>
        ) : null}
      </SidebarHeader>
      <SidebarContent className="px-2 py-3">
        <nav aria-label="Pages">
          <SidebarMenu>
            {!loading && items.map(({ label, icon: Icon, to }) => (
              <SidebarMenuItem key={label}>
                {to ? (
                  <SidebarMenuButton asChild isActive={pathname === to || (to === "/my-maintenance" && (pathname === "/my-payments" || (isCommittee(role) && pathname === "/my-flat"))) || (to === "/fund" && FINANCE_PATHS.includes(pathname)) || (to === "/directory" && HELP_PATHS.includes(pathname))} tooltip={label} className="relative h-9 rounded-lg transition-colors data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground data-[active=true]:font-medium data-[active=true]:before:absolute data-[active=true]:before:left-0 data-[active=true]:before:top-2 data-[active=true]:before:bottom-2 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-full data-[active=true]:before:bg-sidebar-primary">
                    <Link to={societyPath(to, activeSlug) as never} aria-current={pathname === to ? "page" : undefined} onClick={() => setOpenMobile(false)}><Icon /><span>{label}</span></Link>
                  </SidebarMenuButton>
                ) : (
                  <SidebarMenuButton disabled tooltip={label} className="h-10"><Icon /><span>{label}</span></SidebarMenuButton>
                )}
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-2">
        {!loading && (
          <div className="flex items-center gap-2 px-2 pb-2 group-data-[collapsible=icon]:hidden">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{isTenantView ? "Tenant" : (name ?? "Name not set")}</p>
            <p className="text-xs text-sidebar-foreground/70">{isTenantView ? "Tenant view" : roleLabel(role)}</p></div>
            {!isTenantView && (
              <Button asChild variant="ghost" size="icon" className="shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"><Link to={societyPath(settingsDestination(role), activeSlug) as never} aria-label="Settings" title="Settings" onClick={() => setOpenMobile(false)}><Settings className="size-4" /></Link></Button>
            )}
          </div>
        )}
        <SidebarMenu>
          {!isTenantView && (
            <SidebarMenuItem className="hidden group-data-[collapsible=icon]:block"><SidebarMenuButton asChild tooltip="Settings" isActive={pathname === settingsDestination(role)}><Link to={societyPath(settingsDestination(role), activeSlug) as never} aria-label="Settings" onClick={() => setOpenMobile(false)}><Settings /></Link></SidebarMenuButton></SidebarMenuItem>
          )}
          {portal.isTenantEligible && (
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => {
                  if (isTenantView) {
                    setPinInput("");
                    setPinError("");
                    setPinOpen(true);
                  } else {
                    portal.switchToTenant();
                    setOpenMobile(false);
                    void navigate({ to: societyPath("/my-maintenance", activeSlug) as never, replace: true });
                  }
                }}
                tooltip={isTenantView ? "Switch to Owner" : "Switch to Tenant"}
                className="h-10"
              >
                <KeyRound />
                <span>{isTenantView ? "Switch to Owner" : "Switch to Tenant"}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem><SidebarMenuButton onClick={logout} disabled={loggingOut} tooltip="Sign out" className="h-10"><LogOut /><span>{loggingOut ? "Signing out…" : "Sign out"}</span></SidebarMenuButton></SidebarMenuItem>
          {!isMobile && <SidebarMenuItem><SidebarMenuButton onClick={toggleSidebar} tooltip={state === "expanded" ? "Collapse menu" : "Expand menu"} aria-label={state === "expanded" ? "Collapse menu" : "Expand menu"} className="h-10">{state === "expanded" ? <PanelLeftClose /> : <PanelLeftOpen />}<span>Collapse menu</span></SidebarMenuButton></SidebarMenuItem>}
        </SidebarMenu>
      </SidebarFooter>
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
              setOpenMobile(false);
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
    </Sidebar>
  );
}

function MobileMenu() {
  const { toggleSidebar, openMobile } = useSidebar();
  return <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-sidebar-border bg-white/95 px-4 backdrop-blur-md text-sidebar-foreground md:hidden"><Button variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Open menu" aria-expanded={openMobile} onClick={toggleSidebar}><Menu /></Button><div className="flex flex-1 items-center"><BrandLogo className="h-14 w-auto" /></div><NotificationBell className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" /></header>;
}

export function AppSidebarLayout({ children }: { children: ReactNode }) {
  const { userId, role } = useSessionRole();
  const portal = usePortalMode();
  const activeSlug = useActiveSocietySlug();
  const { pathname: rawPathname } = useLocation();
  const pathname = stripSocietySlug(rawPathname, activeSlug);
  const navigate = useNavigate();
  const isTenantView = Boolean(userId) && role === "resident" && !portal.loading && portal.mode === "tenant";

  useEffect(() => {
    if (
      isTenantView &&
      pathname !== "/my-maintenance" &&
      pathname !== "/my-payments" &&
      pathname !== "/announcements" &&
      pathname !== "/auth" &&
      pathname !== "/pilot-terms" &&
      pathname !== "/reset-password"
    ) {
      void navigate({ to: societyPath("/my-maintenance", activeSlug) as never, replace: true });
    }
  }, [isTenantView, pathname, activeSlug, navigate]);

  return (
    <SidebarProvider className="app-navigation">
      <Navigation />
      <div className="relative min-w-0 flex-1">
        <MobileMenu />
        <div className="absolute right-4 top-3 z-20 hidden md:block">
          <NotificationBell className="border border-border bg-card shadow-sm" />
        </div>
        {!isTenantView && <ApprovalNotification />}
        {!isTenantView && <ComplaintNotification />}
        {!isTenantView && <ReminderAlert />}
        <LicenseGate>
          <FinanceTabs />
          <HelpTabs />
          {children}
        </LicenseGate>
        {!isTenantView && <VoiceAssistant />}
      </div>
    </SidebarProvider>
  );
}