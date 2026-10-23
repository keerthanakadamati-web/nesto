import { createFileRoute } from "@tanstack/react-router";
import { AdministrativePage } from "@/components/administrative-pages";
export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [
    { title: "Settings — NestLedger" }, { name: "description", content: "Labanya Enclave application and apartment configuration." },
    { property: "og:title", content: "Settings — NestLedger" }, { property: "og:description", content: "Labanya Enclave application and apartment configuration." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <AdministrativePage page="settings" />,
});