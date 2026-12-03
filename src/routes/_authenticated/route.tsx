import { Outlet, createFileRoute, redirect, useRouterState } from "@tanstack/react-router";

import { getFirebaseUser } from "@/integrations/firebase/client";
import { AppSidebarLayout } from "@/components/app-sidebar";
import { fetchUserPilotTermsStatus, requiresPilotAcceptance } from "@/lib/pilot-terms";
import { loadSessionInfo } from "@/lib/session";
import { societyPath } from "@/lib/society-url";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const user = await getFirebaseUser();
    if (!user) {
      throw redirect({ to: "/auth" });
    }
    const needSession =
      location.pathname !== "/pilot-terms" &&
      location.pathname !== "/societies" &&
      location.pathname !== "/license";
    const [pilotTerms, info] = await Promise.all([
      fetchUserPilotTermsStatus(user.uid),
      needSession ? loadSessionInfo().catch(() => null) : Promise.resolve(null),
    ]);
    if (requiresPilotAcceptance(pilotTerms) && location.pathname !== "/pilot-terms") {
      throw redirect({ to: "/pilot-terms", replace: true });
    }
    if (info && info.role !== "admin" && info.societySlug) {
      const target = societyPath(location.pathname, info.societySlug);
      if (target !== location.pathname) {
        throw redirect({ to: target as never, replace: true });
      }
    }
    return { pilotTerms };
  },
  component: AuthenticatedShell,
});

function AuthenticatedShell() {
  const pathname = useRouterState({ select: state => state.location.pathname });
  if (pathname === "/pilot-terms") return <Outlet />;
  return <AppSidebarLayout><Outlet /></AppSidebarLayout>;
}
