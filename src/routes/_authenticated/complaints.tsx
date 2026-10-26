import { createFileRoute } from "@tanstack/react-router";
import { queryOptions } from "@tanstack/react-query";
import { listComplaints } from "@/lib/complaints.functions";
import { ComplaintsPage } from "@/components/complaints-page";

export const complaintOptions = queryOptions({ queryKey: ["complaints"], queryFn: () => listComplaints() });
export const Route = createFileRoute("/_authenticated/complaints")({
  head: () => ({ meta: [
    { title: "Complaints — NestLedger" }, { name: "description", content: "Private Labanya Enclave complaints, committee responses and resolution history." },
    { property: "og:title", content: "Complaints — NestLedger" }, { property: "og:description", content: "Track your Labanya Enclave complaints and committee updates securely." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(complaintOptions),
  component: ComplaintsPage,
});