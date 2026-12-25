import { createFileRoute } from "@tanstack/react-router";

import { MyHouseTaxPage } from "@/components/president-house-tax";

export const Route = createFileRoute("/_authenticated/my-house-tax")({
  head: () => ({
    meta: [
      { title: "My House Tax — SadanCloud" },
      {
        name: "description",
        content: "Manage municipal property tax details and receipts for your flat.",
      },
      { property: "og:title", content: "My House Tax — SadanCloud" },
      {
        property: "og:description",
        content: "Municipal house tax tracking and payment records for your own flat.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyHouseTaxRoute,
});

function MyHouseTaxRoute() {
  return <MyHouseTaxPage />;
}
