import { createFileRoute } from "@tanstack/react-router";

import { Panel } from "@/components/app-ui";

export const Route = createFileRoute("/_authenticated/announcements")({
  head: () => ({
    meta: [
      { title: "Announcements — Labanya Enclave Accounts" },
      { name: "description", content: "Notices from the Labanya Enclave committee." },
      { property: "og:title", content: "Announcements — Labanya Enclave Accounts" },
      { property: "og:description", content: "Notices from the Labanya Enclave committee." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Announcements,
});

function Announcements() {
  return (
    <main className="min-h-screen px-4 py-8 md:px-10">
      <div className="mx-auto max-w-3xl">
        <h1 className="font-display text-4xl font-bold tracking-tight">Announcements</h1>
        <Panel className="mt-8">
          <p className="text-muted-foreground">No announcements yet.</p>
        </Panel>
      </div>
    </main>
  );
}
