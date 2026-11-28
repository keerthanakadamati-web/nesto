import { Outlet, createFileRoute, redirect, useRouterState } from "@tanstack/react-router";

import { getFirebaseUser } from "@/integrations/firebase/client";
import { AppSidebarLayout } from "@/components/app-sidebar";
import { fetchUserPilotTermsStatus, requiresPilotAcceptance } from "@/lib/pilot-terms";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const user = await getFirebaseUser();
    if (!user) {
      throw redirect({ to: "/auth" });
    }
    const pilotTerms = await fetchUserPilotTermsStatus(user.uid);
    if (requiresPilotAcceptance(pilotTerms) && location.pathname !== "/pilot-terms") {
      throw redirect({ to: "/pilot-terms", replace: true });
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
