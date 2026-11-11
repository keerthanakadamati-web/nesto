import { createFileRoute } from "@tanstack/react-router";

import { CommitteeConsole } from "@/components/committee-console";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Committee dashboard — NestInLedger" },
      {
        name: "description",
        content:
          "See paid and pending flats, add residents, record cash payments and issue receipts.",
      },
      { property: "og:title", content: "Committee dashboard — NestInLedger" },
      {
        property: "og:description",
        content: "Maintenance collection overview for the Labanya Enclave committee.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  return <CommitteeConsole view="overview" />;
}
