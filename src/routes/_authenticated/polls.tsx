import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

import { Field, Modal, Notice, Panel, PrimaryButton, QuietButton } from "@/components/app-ui";
import { PageLoader } from "@/components/page-loader";
import { supabase } from "@/integrations/supabase/client";
import { useSessionRole } from "@/lib/session";
import { canSubmitChanges } from "@/lib/permissions";

export const Route = createFileRoute("/_authenticated/polls")({
  head: () => ({
    meta: [
      { title: "Polls & Voting — Labanya Enclave" },
      { name: "description", content: "Society polls for Labanya Enclave. One vote per owner-occupied flat. Rented flats cannot vote." },
      { property: "og:title", content: "Polls & Voting — Labanya Enclave" },
      { property: "og:description", content: "Society polls for Labanya Enclave. One vote per owner-occupied flat. Rented flats cannot vote." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Polls,
});

type Poll = { id: string; title: string; description: string | null; status: string; expires_at: string | null; created_at: string };
type Option = { id: string; poll_id: string; label: string; sort_order: number };
type Vote = { poll_id: string; option_id: string; flat_id: string };
type Flat = { id: string; flat_number: string; occupancy?: string };
type FlatFull = Flat & { resident_name: string };
type Count = { poll_id: string; option_id: string; votes: number };

const isOpen = (p: Poll) => p.status === "active" && (!p.expires_at || new Date(p.expires_at) > new Date());
const fmt = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function Polls() {
  const { role, userId, loading } = useSessionRole();
  const canManage = canSubmitChanges(role);
  const canSeeVoters = role === "president" || role === "secretary";
  const [eligible, setEligible] = useState(0);
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [votes, setVotes] = useState<Vote[]>([]);
  const [myFlats, setMyFlats] = useState<Flat[]>([]);
  const [counts, setCounts] = useState<Count[]>([]);
  const [allFlats, setAllFlats] = useState<FlatFull[]>([]);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", options: ["", ""], deadline: "" });

  const refresh = useCallback(async () => {
    const [p, o, v, f, c, af, el] = await Promise.all([
      supabase.from("society_polls").select("*").order("created_at", { ascending: false }),
      supabase.from("society_poll_options").select("*").order("sort_order"),
      supabase.from("society_poll_votes").select("poll_id, option_id, flat_id"),
      userId ? supabase.from("flats").select("id, flat_number, occupancy").eq("resident_user_id", userId) : Promise.resolve({ data: [], error: null }),
      supabase.rpc("poll_vote_counts"),
      canSeeVoters ? supabase.from("flats").select("id, flat_number, resident_name").eq("occupancy", "owner").order("flat_number") : Promise.resolve({ data: [], error: null }),
      supabase.rpc("poll_eligible_flats"),
    ]);
    const e = p.error ?? o.error ?? v.error ?? c.error;
    if (e) { setErr(e.message); setPolls([]); return; }
    setPolls(p.data as Poll[]); setOptions(o.data as Option[]); setVotes(v.data as Vote[]); setMyFlats(((f.data ?? []) as Flat[]).filter((x) => x.occupancy === "owner"));
    setEligible(Number(el.data ?? 0));
    setCounts((c.data ?? []) as Count[]); setAllFlats((af.data ?? []) as FlatFull[]);
  }, [userId, canSeeVoters]);
  useEffect(() => { if (!loading) refresh(); }, [loading, refresh]);

  async function vote(poll: Poll) {
    const opt = choice[poll.id];
    const flat = myFlats.find((fl) => !votes.some((v) => v.poll_id === poll.id && v.flat_id === fl.id));
    if (!opt || !flat) return;
    setErr(""); setMsg("");
    const { error } = await supabase.rpc("cast_poll_vote", { _poll: poll.id, _option: opt, _flat: flat.id });
    if (error) { setErr(error.message); return; }
    setMsg(`Vote saved for flat ${flat.flat_number}.`); refresh();
  }

  async function create() {
    const opts = form.options.map((s) => s.trim()).filter(Boolean);
    if (!form.title.trim()) { setErr("Please write the question."); return; }
    if (opts.length < 2) { setErr("Please give at least 2 choices."); return; }
    const { data, error } = await supabase.from("society_polls").insert({
      title: form.title.trim(), description: form.description.trim() || null,
      expires_at: form.deadline ? new Date(`${form.deadline}T23:59:59`).toISOString() : null,
    }).select("id").single();
    if (error || !data) { setErr(error?.message ?? "Could not create poll."); return; }
    const { error: e2 } = await supabase.from("society_poll_options").insert(opts.map((label, i) => ({ poll_id: data.id, label, sort_order: i })));
    if (e2) { setErr(e2.message); return; }
    setCreating(false); setForm({ title: "", description: "", options: ["", ""], deadline: "" });
    setMsg("Poll created."); refresh();
  }

  async function close(p: Poll) {
    const { error } = await supabase.from("society_polls").update({ status: "closed" }).eq("id", p.id);
    if (error) setErr(error.message); else refresh();
  }
  async function remove(p: Poll) {
    const { error } = await supabase.from("society_polls").delete().eq("id", p.id);
    if (error) setErr(error.message); else refresh();
  }

  if (loading || polls === null) return <PageLoader title="Loading Polls…" subtitle="Fetching society votes" />;

  const open = polls.filter(isOpen);
  const past = polls.filter((p) => !isOpen(p));

  function Card({ p }: { p: Poll }) {
    const opts = options.filter((o) => o.poll_id === p.id);
    const pv = votes.filter((v) => v.poll_id === p.id);
    const pc = counts.filter((c) => c.poll_id === p.id);
    const total = pc.reduce((s, c) => s + Number(c.votes), 0);
    const myVote = pv.find((v) => myFlats.some((f) => f.id === v.flat_id));
    const canVote = isOpen(p) && myFlats.some((f) => !pv.some((v) => v.flat_id === f.id));
    const showResults = !canVote || canManage;
    return (
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">{p.title}</h3>
            {p.description ? <p className="mt-1 text-sm text-muted-foreground">{p.description}</p> : null}
            <p className="mt-1 text-xs text-muted-foreground">
              {total} of {eligible} owner flats voted{p.expires_at ? ` · Ends ${fmt(p.expires_at)}` : ""}{!isOpen(p) ? " · Closed" : ""}
            </p>
          </div>
          {canManage ? (
            <div className="flex gap-2">
              {isOpen(p) ? <QuietButton onClick={() => close(p)}>Close poll</QuietButton> : null}
              <QuietButton onClick={() => remove(p)}>Delete</QuietButton>
            </div>
          ) : null}
        </div>
        <div className="mt-4 space-y-2">
          {opts.map((o) => {
            const n = Number(pc.find((c) => c.option_id === o.id)?.votes ?? 0);
            const pct = total ? Math.round((n / total) * 100) : 0;
            if (canVote && !showResults) {
              return (
                <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ring-1 ring-border hover:bg-accent/40">
                  <input type="radio" name={p.id} checked={choice[p.id] === o.id} onChange={() => setChoice({ ...choice, [p.id]: o.id })} />
                  <span>{o.label}</span>
                </label>
              );
            }
            return (
              <div key={o.id} className="relative overflow-hidden rounded-lg px-3 py-2.5 ring-1 ring-border">
                <div className="absolute inset-y-0 left-0 bg-primary/10 transition-all duration-700" style={{ width: `${pct}%` }} />
                <div className="relative flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2">
                    {canVote ? <input type="radio" name={p.id} checked={choice[p.id] === o.id} onChange={() => setChoice({ ...choice, [p.id]: o.id })} /> : null}
                    <span className={myVote?.option_id === o.id ? "font-semibold" : ""}>{o.label}{myVote?.option_id === o.id ? " ✓ (your vote)" : ""}</span>
                  </span>
                  <span className="tabular-nums text-muted-foreground">{pct}% · {n}</span>
                </div>
              </div>
            );
          })}
        </div>
        {canSeeVoters && allFlats.length ? (
          <details className="mt-4 rounded-lg ring-1 ring-border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">Who voted what (only President & Secretary see this)</summary>
            <div className="divide-y divide-border text-sm">
              {allFlats.map((fl) => {
                const v = pv.find((x) => x.flat_id === fl.id);
                const label = v ? opts.find((o) => o.id === v.option_id)?.label : null;
                return (
                  <div key={fl.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span>Flat {fl.flat_number} · {fl.resident_name}</span>
                    <span className={label ? "font-semibold" : "text-muted-foreground"}>{label ?? "Not voted"}</span>
                  </div>
                );
              })}
            </div>
          </details>
        ) : null}
        {canVote ? <PrimaryButton className="mt-4" disabled={!choice[p.id]} onClick={() => vote(p)}>Cast vote</PrimaryButton> : null}
      </Panel>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Polls & Voting</h1>
          <p className="text-sm text-muted-foreground">One vote per owner-occupied flat. Rented flats cannot vote.</p>
        </div>
        {canManage ? <PrimaryButton onClick={() => { setErr(""); setCreating(true); }}>New poll</PrimaryButton> : null}
      </div>
      <Notice tone="error">{err}</Notice>
      <Notice tone="ok">{msg}</Notice>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Open polls</h2>
        {open.length ? open.map((p) => <Card key={p.id} p={p} />) : <p className="text-sm text-muted-foreground">No open polls right now.</p>}
      </section>
      {past.length ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Past results</h2>
          {past.map((p) => <Card key={p.id} p={p} />)}
        </section>
      ) : null}

      {creating ? (
        <Modal title="New poll" onClose={() => setCreating(false)}>
          <div className="space-y-3">
            <Field label="Question" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Should we upgrade the CCTV cameras?" />
            <Field label="Details (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            {form.options.map((o, i) => (
              <Field key={i} label={`Choice ${i + 1}`} value={o} onChange={(e) => { const a = [...form.options]; a[i] = e.target.value; setForm({ ...form, options: a }); }} />
            ))}
            {form.options.length < 4 ? <QuietButton onClick={() => setForm({ ...form, options: [...form.options, ""] })}>Add choice</QuietButton> : null}
            <Field label="Last date (optional)" type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
            <Notice tone="error">{err}</Notice>
            <PrimaryButton onClick={create}>Create poll</PrimaryButton>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
