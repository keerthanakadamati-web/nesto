import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";

import { collection, getDocs, query, where } from "firebase/firestore";
import { BrandLogo } from "@/components/brand-logo";
import { Eyebrow, Panel } from "@/components/app-ui";
import { getFirebaseFirestore } from "@/integrations/firebase/client";
import { safeLocalSet } from "@/lib/safe-storage";

type Society = { slug: string; code: string; name: string; city: string | null };

export const Route = createFileRoute("/$slug/")({
  head: ({ params }) => ({
    meta: [
      { title: `Sign in — ${params.slug} · SadanCloud` },
      { name: "description", content: "Sign in to your apartment's maintenance and society account." },
      { property: "og:title", content: `${params.slug} · SadanCloud` },
      { property: "og:description", content: "Your apartment's maintenance dues, payments and notices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SocietyEntry,
});

function SocietyEntry() {
  const { slug } = Route.useParams();
  const [state, setState] = useState<"loading" | "missing" | Society>("loading");

  useEffect(() => {
    let active = true;
    const db = getFirebaseFirestore();
    getDocs(query(collection(db, "societies"), where("slug", "==", slug)))
      .then((snap) => {
        if (!active) return;
        const first = snap.docs[0];
        if (!first) return setState("missing");
        const data = first.data();
        const row: Society = {
          slug: String(data["slug"] ?? slug),
          code: String(data["code"] ?? ""),
          name: String(data["name"] ?? ""),
          city: typeof data["city"] === "string" ? data["city"] : null,
        };
        safeLocalSet("nil.society", row.slug);
        setState(row);
      })
      .catch(() => {
        if (active) setState("missing");
      });
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <Panel className="w-full max-w-md px-7 py-10 text-center md:px-12">
        {state === "loading" ? (
          <p className="text-muted-foreground">Finding your apartment…</p>
        ) : state === "missing" ? (
          <>
            <h1 className="font-display text-2xl font-bold">Apartment not found</h1>
            <p className="mt-3 text-muted-foreground">Please check the link you were given.</p>
            <Link to="/" className="mt-6 inline-block font-semibold text-primary underline">
              Go to home page
            </Link>
          </>
        ) : (
          <>
            <div className="mb-4 flex justify-center">
              <div className="logo-3d-sparkle">
                <BrandLogo sparkle className="h-32 w-auto sm:h-36" />
              </div>
            </div>
            <Eyebrow>Welcome home</Eyebrow>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight">{state.name}</h1>
            {state.city ? <p className="mt-1 text-muted-foreground">{state.city}</p> : null}
            <Link
              to="/auth"
              search={{ society: state.slug }}
              className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-sidebar-border bg-sidebar-accent px-6 py-4 text-base font-semibold text-sidebar-accent-foreground shadow-pill hover:bg-accent"
            >
              Sign in <ArrowRight className="size-5" aria-hidden="true" />
            </Link>
            <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              Each resident sees only their own flat.
            </p>
          </>
        )}
      </Panel>
    </main>
  );
}
