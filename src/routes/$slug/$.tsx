import { createFileRoute, redirect } from "@tanstack/react-router";
import { Suspense, lazy, type ComponentType, type LazyExoticComponent } from "react";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";

import { AppSidebarLayout } from "@/components/app-sidebar";
import { PageLoader } from "@/components/page-loader";
import { getFirebaseFirestore, getFirebaseUser } from "@/integrations/firebase/client";
import { isCommittee } from "@/lib/permissions";
import { fetchUserPilotTermsStatus, requiresPilotAcceptance } from "@/lib/pilot-terms";
import { clearSessionCache, fetchUserRole } from "@/lib/session";
import { societyPath } from "@/lib/society-url";

const lazyRoute = (load: () => Promise<{ Route: { options: { component?: unknown } } }>) =>
  lazy(() => load().then((m) => ({ default: m.Route.options.component as ComponentType })));

const LazyDashboard = lazyRoute(() => import("@/routes/_authenticated/dashboard"));

const PAGES: Record<string, LazyExoticComponent<ComponentType>> = {
  announcements: lazyRoute(() => import("@/routes/_authenticated/announcements")),
  approvals: lazyRoute(() => import("@/routes/_authenticated/approvals")),
  chat: lazyRoute(() => import("@/routes/_authenticated/chat")),
  committee: lazyRoute(() => import("@/routes/_authenticated/committee")),
  complaints: lazyRoute(() => import("@/routes/_authenticated/complaints")),
  "daily-expenses": lazyRoute(() => import("@/routes/_authenticated/daily-expenses")),
  dashboard: LazyDashboard,
  demo: lazyRoute(() => import("@/routes/demo")),
  directory: lazyRoute(() => import("@/routes/_authenticated/directory")),
  documents: lazyRoute(() => import("@/routes/_authenticated/documents")),
  equipment: lazyRoute(() => import("@/routes/_authenticated/equipment")),
  expenses: lazyRoute(() => import("@/routes/_authenticated/expenses")),
  flats: lazyRoute(() => import("@/routes/_authenticated/flats")),
  fund: lazyRoute(() => import("@/routes/_authenticated/fund")),
  gallery: LazyDashboard,
  "house-tax": lazyRoute(() => import("@/routes/_authenticated/house-tax")),
  maintenance: lazyRoute(() => import("@/routes/_authenticated/maintenance")),
  "my-flat": lazyRoute(() => import("@/routes/_authenticated/my-flat")),
  "my-house-tax": lazyRoute(() => import("@/routes/_authenticated/my-house-tax")),
  "my-maintenance": lazyRoute(() => import("@/routes/_authenticated/my-maintenance")),
  "my-payments": lazyRoute(() => import("@/routes/_authenticated/my-payments")),
  "my-tenants": lazyRoute(() => import("@/routes/_authenticated/my-tenants")),
  owners: lazyRoute(() => import("@/routes/_authenticated/owners")),
  payments: lazyRoute(() => import("@/routes/_authenticated/payments")),
  polls: lazyRoute(() => import("@/routes/_authenticated/polls")),
  profile: lazyRoute(() => import("@/routes/_authenticated/profile")),
  reports: LazyDashboard,
  settings: lazyRoute(() => import("@/routes/_authenticated/settings")),
  storage: LazyDashboard,
  support: lazyRoute(() => import("@/routes/_authenticated/support")),
  tenants: lazyRoute(() => import("@/routes/_authenticated/tenants")),
};

const slugLookupCache = new Map<string, Promise<{ id: string } | null>>();

function lookupSocietyBySlug(slug: string): Promise<{ id: string } | null> {
  const key = slug.trim().toLowerCase();
  const cached = slugLookupCache.get(key);
  if (cached) return cached;
  const db = getFirebaseFirestore();
  const promise = getDocs(query(collection(db, "societies"), where("slug", "==", slug))).then((snap) => {
    const first = snap.docs[0];
    if (!first) {
      slugLookupCache.delete(key);
      return null;
    }
    return { id: first.id };
  });
  slugLookupCache.set(key, promise);
  promise.catch(() => { slugLookupCache.delete(key); });
  return promise;
}

export const Route = createFileRoute("/$slug/$")({
  ssr: false,
  beforeLoad: async ({ params, context }) => {
    const user = await getFirebaseUser();
    if (!user) {
      throw redirect({ to: "/auth", search: { society: params.slug }, replace: true });
    }
    const db = getFirebaseFirestore();
    const [pilotTerms, { role, societyId }, target] = await Promise.all([
      fetchUserPilotTermsStatus(user.uid),
      fetchUserRole(user.uid),
      lookupSocietyBySlug(params.slug),
    ]);
    if (requiresPilotAcceptance(pilotTerms)) {
      throw redirect({ to: "/pilot-terms", replace: true });
    }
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
      context.queryClient.clear();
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
    if (sub === "approvals") {
      const { Route: R } = await import("@/routes/_authenticated/approvals");
      await invoke(R.options.loader);
    } else if (sub === "complaints") {
      const { Route: R } = await import("@/routes/_authenticated/complaints");
      await invoke(R.options.loader);
    } else if (sub === "documents") {
      const { Route: R } = await import("@/routes/_authenticated/documents");
      await invoke(R.options.loader);
    }
  },
  component: SocietyScopedShell,
});

function SocietyScopedShell() {
  const { _splat } = Route.useParams();
  const sub = (_splat ?? "").replace(/^\/+|\/+$/g, "");
  const Page = PAGES[sub] ?? LazyDashboard;
  return (
    <AppSidebarLayout>
      <Suspense fallback={<PageLoader title="Loading page…" />}>
        <Page />
      </Suspense>
    </AppSidebarLayout>
  );
}
