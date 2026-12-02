import { createFileRoute, redirect } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";

import { AppSidebarLayout } from "@/components/app-sidebar";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { isCommittee } from "@/lib/permissions";
import { fetchUserPilotTermsStatus, requiresPilotAcceptance } from "@/lib/pilot-terms";
import { clearSessionCache, fetchUserRole } from "@/lib/session";
import { societyPath } from "@/lib/society-url";

import { Route as AnnouncementsRoute } from "@/routes/_authenticated/announcements";
import { Route as ApprovalsRoute } from "@/routes/_authenticated/approvals";
import { Route as ComplaintsRoute } from "@/routes/_authenticated/complaints";
import { Route as DailyExpensesRoute } from "@/routes/_authenticated/daily-expenses";
import { Route as DashboardRoute } from "@/routes/_authenticated/dashboard";
import { Route as DemoRoute } from "@/routes/demo";
import { Route as DirectoryRoute } from "@/routes/_authenticated/directory";
import { Route as DocumentsRoute } from "@/routes/_authenticated/documents";
import { Route as EquipmentRoute } from "@/routes/_authenticated/equipment";
import { Route as ExpensesRoute } from "@/routes/_authenticated/expenses";
import { Route as FlatsRoute } from "@/routes/_authenticated/flats";
import { Route as FundRoute } from "@/routes/_authenticated/fund";
import { Route as MaintenanceRoute } from "@/routes/_authenticated/maintenance";
import { Route as MyFlatRoute } from "@/routes/_authenticated/my-flat";
import { Route as MyMaintenanceRoute } from "@/routes/_authenticated/my-maintenance";
import { Route as MyPaymentsRoute } from "@/routes/_authenticated/my-payments";
import { Route as MyTenantsRoute } from "@/routes/_authenticated/my-tenants";
import { Route as OwnersRoute } from "@/routes/_authenticated/owners";
import { Route as PaymentsRoute } from "@/routes/_authenticated/payments";
import { Route as PollsRoute } from "@/routes/_authenticated/polls";
import { Route as ProfileRoute } from "@/routes/_authenticated/profile";
import { Route as SettingsRoute } from "@/routes/_authenticated/settings";
import { Route as SupportRoute } from "@/routes/_authenticated/support";
import { Route as TenantsRoute } from "@/routes/_authenticated/tenants";

const PAGES: Record<string, ComponentType> = {
  announcements: AnnouncementsRoute.options.component as ComponentType,
  approvals: ApprovalsRoute.options.component as ComponentType,
  complaints: ComplaintsRoute.options.component as ComponentType,
  "daily-expenses": DailyExpensesRoute.options.component as ComponentType,
  dashboard: DashboardRoute.options.component as ComponentType,
  demo: DemoRoute.options.component as ComponentType,
  directory: DirectoryRoute.options.component as ComponentType,
  documents: DocumentsRoute.options.component as ComponentType,
  equipment: EquipmentRoute.options.component as ComponentType,
  expenses: ExpensesRoute.options.component as ComponentType,
  flats: FlatsRoute.options.component as ComponentType,
  fund: FundRoute.options.component as ComponentType,
  gallery: DashboardRoute.options.component as ComponentType,
  maintenance: MaintenanceRoute.options.component as ComponentType,
  "my-flat": MyFlatRoute.options.component as ComponentType,
  "my-maintenance": MyMaintenanceRoute.options.component as ComponentType,
  "my-payments": MyPaymentsRoute.options.component as ComponentType,
  "my-tenants": MyTenantsRoute.options.component as ComponentType,
  owners: OwnersRoute.options.component as ComponentType,
  payments: PaymentsRoute.options.component as ComponentType,
  polls: PollsRoute.options.component as ComponentType,
  profile: ProfileRoute.options.component as ComponentType,
  reports: DashboardRoute.options.component as ComponentType,
  settings: SettingsRoute.options.component as ComponentType,
  storage: DashboardRoute.options.component as ComponentType,
  support: SupportRoute.options.component as ComponentType,
  tenants: TenantsRoute.options.component as ComponentType,
};

export const Route = createFileRoute("/$slug/$")({
  ssr: false,
  beforeLoad: async ({ params }) => {
    const user = await getFirebaseUser();
    if (!user) {
      throw redirect({ to: "/auth", search: { society: params.slug }, replace: true });
    }
    const pilotTerms = await fetchUserPilotTermsStatus(user.uid);
    if (requiresPilotAcceptance(pilotTerms)) {
      throw redirect({ to: "/pilot-terms", replace: true });
    }
    const db = getFirebaseFirestore();
    const [{ role, societyId }, socSnap] = await Promise.all([
      fetchUserRole(user.uid),
      getDocs(query(collection(db, "societies"), where("slug", "==", params.slug))),
    ]);
    const target = socSnap.docs[0];
    if (!target) {
      if (role === "admin") throw redirect({ to: "/societies", replace: true });
      if (societyId) {
        const ownSnap = await getDoc(doc(db, "societies", societyId)).catch(() => null);
        const ownSlug = ownSnap?.exists() ? String(ownSnap.data()["slug"] ?? "") : "";
        if (ownSlug) {
          const home = isCommittee(role) ? "/dashboard" : "/my-flat";
          throw redirect({ to: societyPath(home, ownSlug) as never, replace: true });
        }
      }
      throw redirect({ to: "/auth", replace: true });
    }

    if (role !== "admin" && societyId !== target.id) {
      if (societyId) {
        const ownSnap = await getDoc(doc(db, "societies", societyId)).catch(() => null);
        const ownSlug = ownSnap?.exists() ? String(ownSnap.data()["slug"] ?? "") : "";
        if (ownSlug) {
          const home = isCommittee(role) ? "/dashboard" : "/my-flat";
          throw redirect({ to: societyPath(home, ownSlug) as never, replace: true });
        }
      }
      throw redirect({ to: "/auth", replace: true });
    }

    if (role === "admin" && societyId !== target.id) {
      await setDoc(doc(db, "user_roles", user.uid), { society_id: target.id }, { merge: true });
      clearSessionCache();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("session-changed"));
      }
    }

    const sub = (params._splat ?? "").replace(/^\/+|\/+$/g, "");
    if (!sub) {
      const home = isCommittee(role) ? "/dashboard" : "/my-flat";
      throw redirect({ to: societyPath(home, params.slug) as never, replace: true });
    }
    if (sub === "societies" || sub === "license") {
      throw redirect({ to: `/${sub}` as never, replace: true });
    }
    return { pilotTerms, sub };
  },
  loader: async (args) => {
    const sub = (args.params._splat ?? "").replace(/^\/+|\/+$/g, "");
    const invoke = (fn: unknown) => (typeof fn === "function" ? fn(args) : undefined);
    if (sub === "approvals") await invoke(ApprovalsRoute.options.loader);
    if (sub === "complaints") await invoke(ComplaintsRoute.options.loader);
    if (sub === "documents") await invoke(DocumentsRoute.options.loader);
  },
  component: SocietyScopedShell,
});

function SocietyScopedShell() {
  const { _splat } = Route.useParams();
  const sub = (_splat ?? "").replace(/^\/+|\/+$/g, "");
  const Page = PAGES[sub] ?? (DashboardRoute.options.component as ComponentType);
  return (
    <AppSidebarLayout>
      <Page />
    </AppSidebarLayout>
  );
}
