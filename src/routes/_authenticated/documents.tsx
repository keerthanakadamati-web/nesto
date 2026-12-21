import { createFileRoute } from "@tanstack/react-router";
import { PageHero } from "@/components/app-ui";
import { SocietyDocuments } from "@/components/society-documents";
import { LegalDocuments, legalDocumentsQuery } from "@/components/legal-documents";
import { useSessionRole } from "@/lib/session";
export const Route = createFileRoute("/_authenticated/documents")({
  loader: ({ context }) => context.queryClient.ensureQueryData(legalDocumentsQuery),
  head: () => ({ meta: [
    { title: "Documents — SadanCloud" }, { name: "description", content: "Society documents and records." },
    { property: "og:title", content: "Documents — SadanCloud" }, { property: "og:description", content: "Society documents and records." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: DocumentsPage,
});
function DocumentsPage() {
  const { societyName } = useSessionRole();
  return <main className="min-h-screen px-3 py-4 md:px-10 md:py-8"><div className="mx-auto max-w-6xl space-y-5"><PageHero eyebrow={societyName || "Your apartment"} title="Documents" subtitle="Society records, service warranties & official bylaws." /><SocietyDocuments /><LegalDocuments /></div></main>;
}
