import { createFileRoute } from "@tanstack/react-router";
import { GalleryPage, galleryQuery } from "@/components/gallery-page";

export const Route = createFileRoute("/_authenticated/gallery")({
  head: () => ({ meta: [
    { title: "Event photos — NestInLedger" }, { name: "description", content: "Private LABANYA ENCLAVE event albums and published photo downloads." },
    { property: "og:title", content: "Event photos — NestInLedger" }, { property: "og:description", content: "LABANYA ENCLAVE community event photo albums." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(galleryQuery), component: GalleryPage,
});