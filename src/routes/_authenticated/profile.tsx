import { createFileRoute } from "@tanstack/react-router";

import { OwnerPortal } from "@/components/owner-portal";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "My Profile — SadanCloud" },
      { name: "description", content: "Your profile, flat details, email and mobile number." },
      { property: "og:title", content: "My Profile — SadanCloud" },
      { property: "og:description", content: "Your email, name and mobile number." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <OwnerPortal view="profile" />,
});
