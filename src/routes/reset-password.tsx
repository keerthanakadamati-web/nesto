import { createFileRoute, Link } from "@tanstack/react-router";
import { Eyebrow, Notice, Panel } from "@/components/app-ui";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reset password — SadanCloud" },
      { name: "description", content: "Reset your SadanCloud password securely." },
      { property: "og:title", content: "Reset password — SadanCloud" },
      { property: "og:description", content: "Reset your SadanCloud password securely." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Eyebrow>SadanCloud</Eyebrow>
        <h1 className="mt-1 font-display text-3xl font-bold">Reset password</h1>
        <Panel className="mt-6 space-y-4">
          <Notice tone="ok">
            Firebase handles password changes through the secure link in your reset email. After
            choosing a new password there, return here to sign in.
          </Notice>
          <Link to="/auth" className="block text-center text-sm text-primary">
            Back to sign in
          </Link>
        </Panel>
      </div>
    </main>
  );
}
