import { createFileRoute } from "@tanstack/react-router";

import { AdministrativePage } from "@/components/administrative-pages";

export const Route = createFileRoute("/_authenticated/flats")({
  head: () => ({
    meta: [
      { title: "Flats — NestLedger" },
      {
        name: "description",
        content:
          "Flat details, occupancy and linked owners for Labanya Enclave.",
      },
      { property: "og:title", content: "Flats — NestLedger" },
      {
        property: "og:description",
        content: "Labanya Enclave flat records and occupancy.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Flats,
});

function Flats() {
  return <AdministrativePage page="flats" />;
}
