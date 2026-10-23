import { createFileRoute } from "@tanstack/react-router";
import { CommitteeConsole } from "@/components/committee-console";
export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [
    { title: "Settings — NestLedger" }, { name: "description", content: "Labanya Enclave society UPI payment settings." },
    { property: "og:title", content: "Settings — NestLedger" }, { property: "og:description", content: "Labanya Enclave society UPI payment settings." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <CommitteeConsole view="settings" />,
});