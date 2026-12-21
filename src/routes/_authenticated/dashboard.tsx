import { createFileRoute, useParams, useSearch } from "@tanstack/react-router";

import { CommitteeConsole } from "@/components/committee-console";
import { AdminHome } from "@/components/admin-home";
import { useSessionRole } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Committee dashboard — SadanCloud" },
      {
        name: "description",
        content:
          "See paid and pending flats, add residents, record cash payments and issue receipts.",
      },
      { property: "og:title", content: "Committee dashboard — SadanCloud" },
      {
        property: "og:description",
        content: "Maintenance collection overview for your apartment committee.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { apartment?: string; view?: string } => ({
    ...(s["apartment"] ? { apartment: String(s["apartment"]) } : {}),
    ...(s["view"] ? { view: String(s["view"]) } : {}),
  }),
  component: Dashboard,
});

function Dashboard() {
  const { role, loading } = useSessionRole();
  const { apartment } = useSearch({ strict: false }) as { apartment?: string };
  const { slug } = useParams({ strict: false }) as { slug?: string };
  if (!loading && role === "admin" && !apartment && !slug) return <AdminHome />;
  return <CommitteeConsole view="overview" />;
}
