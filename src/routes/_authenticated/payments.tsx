import { createFileRoute } from "@tanstack/react-router";
import { CommitteeConsole } from "@/components/committee-console";
export const Route = createFileRoute("/_authenticated/payments")({
  head: () => ({ meta: [
    { title: "Payments — NestLedger" }, { name: "description", content: "Labanya Enclave cash payments, UPI confirmations and receipts." },
    { property: "og:title", content: "Payments — NestLedger" }, { property: "og:description", content: "Labanya Enclave cash payments, UPI confirmations and receipts." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: () => <CommitteeConsole view="payments" />,
});