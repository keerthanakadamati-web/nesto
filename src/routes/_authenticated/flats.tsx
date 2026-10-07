import { createFileRoute } from "@tanstack/react-router";

import { CommitteeConsole } from "@/components/committee-console";

export const Route = createFileRoute("/_authenticated/flats")({
  head: () => ({
    meta: [
      { title: "Flats — Labanya Enclave Accounts" },
      {
        name: "description",
        content:
          "See paid and pending flats, add residents, record cash payments and issue receipts.",
      },
      { property: "og:title", content: "Flats — Labanya Enclave Accounts" },
      {
        property: "og:description",
        content: "Maintenance collection overview for the Labanya Enclave committee.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Flats,
});

function Flats() {
  return <CommitteeConsole view="flats" />;
}
