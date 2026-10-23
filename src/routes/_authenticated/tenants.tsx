import { createFileRoute } from "@tanstack/react-router";
import { CommitteeConsole } from "@/components/committee-console";
export const Route = createFileRoute("/_authenticated/tenants")({
  head: () => ({ meta: [
    { title: "Tenants — NestLedger" }, { name: "description", content: "Labanya Enclave occupancy and tenant details." },
    { property: "og:title", content: "Tenants — NestLedger" }, { property: "og:description", content: "Labanya Enclave occupancy and tenant details." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <CommitteeConsole view="tenants" />,
});