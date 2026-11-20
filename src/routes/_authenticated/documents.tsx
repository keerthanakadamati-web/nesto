import { createFileRoute } from "@tanstack/react-router";
import { SocietyDocuments } from "@/components/society-documents";
export const Route = createFileRoute("/_authenticated/documents")({
  head: () => ({ meta: [
    { title: "Documents — NestInLedger" }, { name: "description", content: "Labanya Enclave society documents and records." },
    { property: "og:title", content: "Documents — NestInLedger" }, { property: "og:description", content: "Society documents and records for Labanya Enclave." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: DocumentsPage,
});
function DocumentsPage() {
  return <main className="min-h-screen px-4 py-8 md:px-10"><div className="mx-auto max-w-6xl"><p className="text-sm text-muted-foreground">LABANYA ENCLAVE</p><h1 className="mt-1 text-4xl font-bold">Documents</h1><SocietyDocuments /></div></main>;
}
