import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { Eyebrow, Panel } from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Labanya Enclave Accounts — Maintenance made simple" },
      {
        name: "description",
        content:
          "Residents of Labanya Enclave can check their maintenance dues and pay online. The committee records cash payments and issues receipts.",
      },
      { property: "og:title", content: "Labanya Enclave Accounts" },
      {
        property: "og:description",
        content: "Check your flat's maintenance dues, pay online, and download receipts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active || !data.session) return;
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", data.session.user.id);
      const isAdmin = (roles ?? []).some((r) => r.role === "admin");
      navigate({ to: isAdmin ? "/dashboard" : "/my-flat", replace: true });
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <main className="min-h-screen px-4 py-16 md:px-10">
      <div className="mx-auto max-w-2xl">
        <Eyebrow>Society accounts</Eyebrow>
        <h1 className="mt-1 font-display text-4xl font-bold tracking-tight md:text-5xl">
          Labanya Enclave
        </h1>
        <Panel className="mt-8">
          <p className="text-lg">
            Monthly maintenance is ₹1,500 per flat, due on the 1st of every month.
          </p>
          <p className="mt-3 text-muted-foreground">
            Residents can sign in to see their own dues, pay by UPI, and download receipts.
            Committee members can add flats, record cash payments, and see who has paid.
          </p>
          <Link
            to="/auth"
            className="mt-6 inline-flex items-center justify-center rounded-2xl bg-primary px-6 py-4 text-base font-semibold text-primary-foreground shadow-pill transition hover:-translate-y-0.5"
          >
            Sign in
          </Link>
        </Panel>
      </div>
    </main>
  );
}
