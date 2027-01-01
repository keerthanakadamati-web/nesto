import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { ensureFirebaseAppCheck } from "../integrations/firebase/client";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { safeSessionGet, safeSessionSet } from "../lib/safe-storage";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent px-4 py-2 text-sm font-medium text-sidebar-accent-foreground transition-colors hover:bg-accent"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const [previewDetail, setPreviewDetail] = useState("");
  const message = error instanceof Error ? error.message : String(error);
  useEffect(() => {
    if (isStaleChunkError(message)) { reloadOnceForStaleChunk(); return; }
    if (window.location.hostname.includes("sadan-preview") && message) {
      setPreviewDetail(message);
    }
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, message]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {previewDetail ? (
          <p className="mt-3 rounded-md border border-border bg-muted/50 px-3 py-2 text-left font-mono text-xs text-destructive break-words">
            Preview diagnostic: {previewDetail}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent px-4 py-2 text-sm font-medium text-sidebar-accent-foreground transition-colors hover:bg-accent"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "SadanCloud — Your Society's Digital Home" },
      {
        name: "description",
        content: "Maintenance accounts for apartment residents and committees.",
      },
      { property: "og:title", content: "SadanCloud — Your Society's Digital Home" },
      {
        property: "og:description",
        content: "Maintenance accounts for apartment residents and committees.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#1e3a5f" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "SadanCloud" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
      },
      { rel: "icon", href: "/favicon-tab.png?v=9", type: "image/png" },
      { rel: "manifest", href: "/manifest.webmanifest?v=11" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=10" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const STALE_RELOAD_KEY = "stale-chunk-reload";

function isStaleChunkError(message: string) {
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|is not a valid JavaScript MIME type|Loading chunk|ChunkLoadError/i.test(message);
}

function reloadOnceForStaleChunk() {
  const last = Number(safeSessionGet(STALE_RELOAD_KEY) ?? 0);
  if (Date.now() - last < 10_000) return;
  safeSessionSet(STALE_RELOAD_KEY, String(Date.now()));
  window.location.reload();
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [isPreview, setIsPreview] = useState(false);

  useEffect(() => {
    ensureFirebaseAppCheck();
    setIsPreview(window.location.hostname.includes("sadan-preview"));
    const onPreload = (event: Event) => { event.preventDefault(); reloadOnceForStaleChunk(); };
    const onRejection = (event: PromiseRejectionEvent) => {
      const message = event.reason instanceof Error ? event.reason.message : String(event.reason);
      if (isStaleChunkError(message)) reloadOnceForStaleChunk();
    };
    window.addEventListener("vite:preloadError", onPreload);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("vite:preloadError", onPreload);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {isPreview && (
        <div className="bg-amber-500 px-3 py-1 text-center text-xs font-semibold text-amber-950">
          STAGING PREVIEW (sadan-preview) · Test on S0 Demo before promoting to live sadan.cloud
        </div>
      )}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
