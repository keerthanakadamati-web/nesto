import { createFileRoute } from "@tanstack/react-router";
import { AdministrativePage } from "@/components/administrative-pages";
export const Route = createFileRoute("/_authenticated/maintenance")({
  head: () => ({ meta: [
    { title: "Maintenance — NestLedger" }, { name: "description", content: "Labanya Enclave maintenance balances and payment details." },
    { property: "og:title", content: "Maintenance — NestLedger" }, { property: "og:description", content: "Labanya Enclave maintenance balances and payment details." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <AdministrativePage page="maintenance" />,
});