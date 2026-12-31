import { createFileRoute } from "@tanstack/react-router";
import { SadanChatPanel } from "@/components/sadan-chat-panel";

export const Route = createFileRoute("/_authenticated/chat")({
  component: SocietyChatPage,
});

function SocietyChatPage() {
  return (
    <main className="mx-auto flex h-[calc(100dvh-4.75rem)] min-h-[440px] w-full max-w-4xl flex-col px-0 py-0 md:h-[calc(100dvh-1.5rem)] md:px-6 md:py-3">
      <div className="flex flex-1 flex-col overflow-hidden bg-white md:rounded-2xl md:border md:border-slate-200 md:shadow-sm">
        <SadanChatPanel
          mode="page"
          onSwitchToNaina={() => {
            window.dispatchEvent(new Event("open-naina-drawer"));
          }}
        />
      </div>
    </main>
  );
}
