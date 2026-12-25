import { createFileRoute } from "@tanstack/react-router";

import { CommitteePage } from "@/components/committee-board";

export const Route = createFileRoute("/_authenticated/committee")({
  head: () => ({
    meta: [
      { title: "Managing Committee — SadanCloud" },
      {
        name: "description",
        content: "View the elected managing committee, roles, and term details for your society.",
      },
      { property: "og:title", content: "Managing Committee — SadanCloud" },
      { property: "og:description", content: "Elected managing committee and office bearers." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CommitteeRoute,
});

function CommitteeRoute() {
  return <CommitteePage />;
}
