import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { VoiceAssistant } from "@/components/voice-assistant";
import { useEffect, useState, type ReactNode } from "react";
import { LayoutDashboard, Users, DoorOpen, UserRound, Megaphone, Wrench, CreditCard, Receipt, MessageSquare, Files, LogOut, Menu, X, Landmark, History, Settings, PanelLeftClose, PanelLeftOpen, Images, HardDrive, PhoneCall, Cog, Vote, BadgeCheck, LifeBuoy, Presentation, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { useSessionRole, signOutEverything } from "@/lib/session";
import { isCommittee, roleLabel } from "@/lib/permissions";
import { ApprovalNotification } from "@/components/approval-notification";
import { ComplaintNotification } from "@/components/complaint-notification";
import { GalleryNotification } from "@/components/gallery-notification";
import { NotificationBell } from "@/components/notification-bell";
import { LicenseGate } from "@/components/license-gate";
import { BrandLogo, BrandMark } from "@/components/brand-logo";

type Destination = "/societies" | "/license" | "/polls" | "/equipment" | "/directory" | "/gallery" | "/storage" | "/complaints" | "/documents" | "/owners" | "/tenants" | "/maintenance" | "/payments" | "/settings" | "/reports" | "/approvals" | "/dashboard" | "/my-flat" | "/expenses" | "/flats" | "/fund" | "/my-maintenance" | "/my-payments" | "/my-tenants" | "/announcements" | "/profile" | "/support" | "/demo";
type MenuItem = { label: string; icon: LucideIcon; to?: Destination | undefined };

function Navigation() {
  const { role, loading, name } = useSessionRole();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const [loggingOut, setLoggingOut] = useState(false);
  const home: Destination = isCommittee(role) ? "/dashboard" : "/my-flat";
  const items: MenuItem[] = role === "admin" ? [
    { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard" },
    { label: "Technical Support", icon: LifeBuoy, to: "/support" },
    { label: "Website Renewal", icon: BadgeCheck, to: "/license" },
  ] : role === "treasurer" ? [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "Maintenance", icon: Wrench, to: "/maintenance" },
    { label: "Payments", icon: CreditCard, to: "/payments" },
    { label: "Expenses", icon: Receipt, to: "/expenses" },
    { label: "Corporate Fund", icon: Landmark, to: "/fund" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Finance Settings", icon: Settings, to: "/settings" },
    { label: "Proposals / History", icon: History, to: "/approvals" },
    { label: "Gallery / Event Photos", icon: Images, to: "/gallery" },
    { label: "Emergency Directory", icon: PhoneCall, to: "/directory" },
    { label: "Equipment & AMC", icon: Cog, to: "/equipment" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
  ] : isCommittee(role) ? [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "Flats & Residents", icon: DoorOpen, to: "/flats" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
    { label: "Maintenance", icon: Wrench, to: "/maintenance" },
    { label: "Payments", icon: CreditCard, to: "/payments" },
    { label: "Expenses", icon: Receipt, to: "/expenses" },
    { label: "Corporate Fund", icon: Landmark, to: "/fund" },
    { label: "Complaints", icon: MessageSquare, to: "/complaints" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Gallery / Event Photos", icon: Images, to: "/gallery" },
    { label: "Emergency Directory", icon: PhoneCall, to: "/directory" },
    { label: "Equipment & AMC", icon: Cog, to: "/equipment" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
    { label: "Storage Management", icon: HardDrive, to: "/storage" },
    { label: "Proposals / History", icon: History, to: "/approvals" },
    { label: "Settings", icon: Settings, to: "/settings" },
    ...(role === "admin" || role === "president" || role === "secretary" ? [{ label: "Technical Support", icon: LifeBuoy, to: "/support" as Destination }] : []),
    ...(role === "admin" ? [{ label: "Client Presentation", icon: Presentation, to: "/demo" as Destination }] : []),
    ...(role === "admin" ? [{ label: "Societies", icon: BadgeCheck, to: "/societies" as Destination }, { label: "Website Renewal", icon: BadgeCheck, to: "/license" as Destination }] : []),
  ] : [
    { label: "Dashboard", icon: LayoutDashboard, to: home },
    { label: "Maintenance", icon: Wrench, to: "/my-maintenance" },
    { label: "Payments", icon: CreditCard, to: "/my-payments" },
    { label: "Announcements", icon: Megaphone, to: "/announcements" },
    { label: "Tenants", icon: Users, to: "/my-tenants" },
    { label: "Complaints", icon: MessageSquare, to: "/complaints" },
    { label: "Documents", icon: Files, to: "/documents" },
    { label: "Profile", icon: UserRound, to: "/profile" },
    { label: "Gallery / Event Photos", icon: Images, to: "/gallery" },
    { label: "Emergency Directory", icon: PhoneCall, to: "/directory" },
    { label: "Equipment & AMC", icon: Cog, to: "/equipment" },
    { label: "Polls & Voting", icon: Vote, to: "/polls" },
  ];

  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);

  async function logout() {
    setLoggingOut(true);
    try {
      await signOutEverything();
      setOpenMobile(false);
      await navigate({ to: "/auth", replace: true });
    } finally { setLoggingOut(false); }
  }

  return (
    <Sidebar collapsible="icon" aria-label="Main navigation">
      <SidebarHeader className="border-b border-sidebar-border px-2 py-4">
        <div className="flex min-h-10 items-center gap-2 px-1 group-data-[collapsible=icon]:px-0">
          <BrandMark className="hidden group-data-[collapsible=icon]:block" />
          <BrandLogo className="text-base group-data-[collapsible=icon]:hidden" />
          {isMobile && <Button variant="ghost" size="icon" className="ml-auto text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Close menu" onClick={() => setOpenMobile(false)}><X /></Button>}
        </div>
      </SidebarHeader>
      <SidebarContent className="px-2 py-3">
        <nav aria-label="Pages">
          <SidebarMenu>
            {!loading && items.map(({ label, icon: Icon, to }) => (
              <SidebarMenuItem key={label}>
                {to ? (
                  <SidebarMenuButton asChild isActive={pathname === to} tooltip={label} className="relative h-9 rounded-lg transition-colors data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground data-[active=true]:font-medium data-[active=true]:before:absolute data-[active=true]:before:left-0 data-[active=true]:before:top-2 data-[active=true]:before:bottom-2 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-full data-[active=true]:before:bg-sidebar-primary">
                    <Link to={to} aria-current={pathname === to ? "page" : undefined} onClick={() => setOpenMobile(false)}><Icon /><span>{label}</span></Link>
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
          <div className="px-2 pb-2 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-sm font-semibold">{name ?? "Name not set"}</p>
            <p className="text-xs text-sidebar-foreground/70">{roleLabel(role)}</p>
          </div>
        )}
        <SidebarMenu>
          {role === "admin" && <SidebarMenuItem><SidebarMenuButton asChild isActive={pathname === "/settings"} tooltip="Settings" className="h-10"><Link to="/settings" onClick={() => setOpenMobile(false)}><Settings /><span>Settings</span></Link></SidebarMenuButton></SidebarMenuItem>}
          <SidebarMenuItem><SidebarMenuButton onClick={logout} disabled={loggingOut} tooltip="Sign out" className="h-10"><LogOut /><span>{loggingOut ? "Signing out…" : "Sign out"}</span></SidebarMenuButton></SidebarMenuItem>
          {!isMobile && <SidebarMenuItem><SidebarMenuButton onClick={toggleSidebar} tooltip={state === "expanded" ? "Collapse menu" : "Expand menu"} aria-label={state === "expanded" ? "Collapse menu" : "Expand menu"} className="h-10">{state === "expanded" ? <PanelLeftClose /> : <PanelLeftOpen />}<span>Collapse menu</span></SidebarMenuButton></SidebarMenuItem>}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function MobileMenu() {
  const { toggleSidebar, openMobile } = useSidebar();
  return <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-sidebar-border bg-sidebar/90 px-4 backdrop-blur-md text-sidebar-foreground md:hidden"><Button variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Open menu" aria-expanded={openMobile} onClick={toggleSidebar}><Menu /></Button><BrandLogo className="flex-1 text-sm" markClassName="size-5" /><NotificationBell className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" /></header>;
}

export function AppSidebarLayout({ children }: { children: ReactNode }) {
  return <SidebarProvider className="app-navigation"><Navigation /><div className="relative min-w-0 flex-1"><MobileMenu /><div className="absolute right-4 top-3 z-20 hidden md:block"><NotificationBell className="border border-border bg-card shadow-sm" /></div><ApprovalNotification /><ComplaintNotification /><GalleryNotification /><LicenseGate>{children}</LicenseGate><VoiceAssistant /></div></SidebarProvider>;
}