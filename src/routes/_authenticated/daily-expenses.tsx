import { createFileRoute } from "@tanstack/react-router";
import { PersonalExpensesPage } from "@/components/personal-expenses";

export const Route = createFileRoute("/_authenticated/daily-expenses")({
  head: () => ({
    meta: [
      { title: "My Daily Expenses — SadanCloud" },
      { name: "description", content: "Private monthly household daily expense tracker." },
      { property: "og:title", content: "My Daily Expenses — SadanCloud" },
      { property: "og:description", content: "Private monthly household daily expense tracker." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PersonalExpensesPage,
});
