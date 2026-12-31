import { Link } from "@tanstack/react-router";
import { BellRing, Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Panel, QuietButton } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { shortDate } from "@/lib/format";
import { roleLabel } from "@/lib/permissions";
import {
  fetchMyCommitteeMessages,
  markCommitteeMessageRead,
  type ResidentMessage,
} from "@/lib/resident-messages";

export function CommitteeMessagesCard({ userId }: { userId: string }) {
  const [messages, setMessages] = useState<ResidentMessage[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const rows = await fetchMyCommitteeMessages(userId);
      setMessages(rows);
    } catch {
      setMessages([]);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || messages.length === 0) return null;

  const unreadCount = messages.filter((m) => !m.read_at).length;

  return (
    <Panel className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BellRing className="size-4" />
          </span>
          <div>
            <p className="font-display text-xl font-semibold tracking-tight">
              Messages from Committee
            </p>
            <p className="text-xs text-muted-foreground">
              Individual reminders and updates sent to your flat
            </p>
          </div>
        </div>
        {unreadCount > 0 ? (
          <span className="inline-block rounded-md bg-clay px-2.5 py-1 text-xs font-semibold text-clay-deep">
            {unreadCount} unread
          </span>
        ) : null}
      </div>

      <ul className="mt-4 divide-y divide-border">
        {messages.slice(0, 6).map((m) => (
          <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {!m.read_at ? (
                  <span className="size-2 rounded-full bg-clay-deep" aria-label="Unread" />
                ) : null}
                <p className="font-semibold text-foreground">{m.title}</p>
                <span className="text-xs text-muted-foreground">
                  · From {m.sent_by_name} ({roleLabel(m.sent_by_role)}) · {shortDate(m.sent_at)}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">{m.body}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button asChild size="sm">
                <Link to="/my-maintenance">Pay now</Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.dispatchEvent(new Event("open-sadan-chat"))}
              >
                Reply in SADANCHAT
              </Button>
              {!m.read_at ? (
                <QuietButton
                  onClick={async () => {
                    await markCommitteeMessageRead(m.id);
                    await load();
                  }}
                >
                  <Check className="mr-1 inline size-3.5" />
                  Mark read
                </QuietButton>
              ) : (
                <span className="text-xs text-muted-foreground">Seen</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
