import { createFileRoute, redirect } from "@tanstack/react-router";

import { isCommittee } from "@/lib/permissions";
import { loadSessionInfo } from "@/lib/session";
import { societyPath } from "@/lib/society-url";

export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const info = await loadSessionInfo().catch(() => null);
    if (info?.userId) {
      const target = isCommittee(info.role) ? "/dashboard" : "/my-flat";
      const dest = info.role === "admin" ? target : societyPath(target, info.societySlug);
      throw redirect({ to: dest as never, replace: true });
    }
    throw redirect({ to: "/auth", replace: true });
  },
  head: () => ({
    meta: [
      { title: "SadanCloud — Your Society's Digital Home" },
      {
        name: "description",
        content:
          "Sign in to see your flat's maintenance dues or to open the committee dashboard.",
      },
      { property: "og:title", content: "SadanCloud — Your Society's Digital Home" },
      {
        property: "og:description",
        content: "Sign in to your apartment maintenance accounts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => null,
});
