import { createFileRoute } from "@tanstack/react-router";
import { AdministrativePage } from "@/components/administrative-pages";
export const Route = createFileRoute("/_authenticated/owners")({
  head: () => ({ meta: [
    { title: "Owners — NestLedger" }, { name: "description", content: "Labanya Enclave owner details and linked flat accounts." },
    { property: "og:title", content: "Owners — NestLedger" }, { property: "og:description", content: "Labanya Enclave owner details and linked flat accounts." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <AdministrativePage page="owners" />,
});