import { createFileRoute } from "@tanstack/react-router";

import { HouseTaxTrackerPage } from "@/components/president-house-tax";

export const Route = createFileRoute("/_authenticated/house-tax")({
  head: () => ({
    meta: [
      { title: "House Tax Tracker — SadanCloud" },
      {
        name: "description",
        content:
          "Track municipal house tax payment status across flats and send reminders to owners.",
      },
      { property: "og:title", content: "House Tax Tracker — SadanCloud" },
      {
        property: "og:description",
        content: "Society municipal house tax tracking and owner reminders.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HouseTaxRoute,
});

function HouseTaxRoute() {
  return <HouseTaxTrackerPage />;
}
