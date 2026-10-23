import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowRight, Building2, ShieldCheck } from "lucide-react";

import { Eyebrow, Panel } from "@/components/app-ui";
import { supabase } from "@/integrations/supabase/client";
import { isCommittee, primaryRole } from "@/lib/permissions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NestLedger — Maintenance made simple" },
      {
        name: "description",
        content:
          "Residents of Labanya Enclave can check their maintenance dues and pay online. The committee records cash payments and issues receipts.",
      },
      { property: "og:title", content: "NestLedger" },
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
      const isAdmin = isCommittee(primaryRole(roles ?? []));
      navigate({ to: isAdmin ? "/dashboard" : "/my-flat", replace: true });
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 md:px-6 md:py-20">
      <Panel className="w-full max-w-md px-7 py-10 text-center md:px-12 md:py-14">
        <Eyebrow>Welcome home</Eyebrow>

        <div className="mt-5 flex items-center justify-center gap-2.5">
          <Building2 className="size-6 shrink-0 text-primary" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">
            NestLedger
          </h1>
        </div>
        <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
          Society accounts
        </p>

        <h2 className="mt-9 text-balance font-display text-3xl font-bold tracking-tight md:text-4xl">
          Your community, managed simply.
        </h2>
        <p className="mx-auto mt-4 max-w-sm text-base leading-relaxed text-muted-foreground">
          See your flat's maintenance dues, pay by UPI, and download receipts — monthly
          maintenance is ₹1,500, due on the 1st.
        </p>

        <Link
          to="/auth"
          className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-4 text-base font-semibold text-primary-foreground shadow-pill transition hover:-translate-y-0.5 hover:bg-primary/90 active:translate-y-0 sm:w-auto"
        >
          Sign in
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>

        <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Each resident sees only their own flat.
        </p>
      </Panel>
    </main>
  );
}
