import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Bug, Smartphone, KeyRound, CreditCard, Mail, Gauge, HelpCircle, ImagePlus, Send, CheckCircle2, LifeBuoy, X, type LucideIcon } from "lucide-react";
import { addDoc, collection, doc, getDoc, getDocs, limit, orderBy, query, updateDoc, where } from "firebase/firestore";
import { getFirebaseFirestore, getFirebaseIdToken } from "@/integrations/firebase/client";
import { fetchUserRole, useSessionRole } from "@/lib/session";
import { belongsToSociety } from "@/lib/society-scope";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PageLoader } from "@/components/page-loader";

export const Route = createFileRoute("/_authenticated/support")({
  head: () => ({ meta: [
    { title: "Technical Support · SadanCloud" },
    { name: "description", content: "Ask the website developer for help with any technical problem." },
    { property: "og:title", content: "Technical Support · SadanCloud" },
    { property: "og:description", content: "Ask the website developer for help with any technical problem." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: SupportPage,
});

const TYPES: { label: string; icon: LucideIcon; hint: string }[] = [
  { label: "Something is broken", icon: Bug, hint: "A page or button is not working" },
  { label: "Login problem", icon: KeyRound, hint: "Cannot sign in or reset password" },
  { label: "Payment or receipt", icon: CreditCard, hint: "Wrong amount, missing receipt" },
  { label: "Emails or alerts", icon: Mail, hint: "Reminders or notices not arriving" },
  { label: "Phone / app issue", icon: Smartphone, hint: "Problem on mobile or installed app" },
  { label: "Slow website", icon: Gauge, hint: "Pages take long to open" },
  { label: "Other", icon: HelpCircle, hint: "Anything else" },
];

type Ticket = {
  id: string;
  category: string;
  description: string;
  status: string;
  created_at: string;
  created_email: string | null;
  image_path: string | null;
  society_id: string | null;
  society_name: string | null;
};

const SUPPORT_SCREENSHOTS_ENDPOINT = "https://us-central1-nestin-dc3c1.cloudfunctions.net/supportScreenshots";

async function getSupportAccessToken() {
  const token = await getFirebaseIdToken();
  if (!token) throw new Error("A signed-in session is required.");
  return token;
}

async function uploadFirebaseScreenshot(file: File) {
  const accessToken = await getSupportAccessToken();
  const response = await fetch(`${SUPPORT_SCREENSHOTS_ENDPOINT}?action=upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": file.type },
    body: file,
  });
  if (!response.ok) throw new Error(`Screenshot upload failed with status ${response.status}.`);

  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("path" in result) || typeof result.path !== "string") {
    throw new Error("Screenshot upload returned an invalid response.");
  }
  return result.path;
}

async function deleteFirebaseScreenshot(path: string) {
  const accessToken = await getSupportAccessToken();
  const response = await fetch(
    `${SUPPORT_SCREENSHOTS_ENDPOINT}?action=delete&path=${encodeURIComponent(path)}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) throw new Error(`Screenshot cleanup failed with status ${response.status}.`);
}

function SupportPage() {
  const { role, loading, userId, email, societyId, societyName } = useSessionRole();
  const [type, setType] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const canRaise = role === "president" || role === "secretary";
  const isAdmin = role === "admin";

  const load = async () => {
    if (!userId || (!canRaise && !isAdmin)) {
      setTickets([]);
      return;
    }
    try {
      const db = getFirebaseFirestore();
      const resolvedSocId = societyId ?? (await fetchUserRole(userId)).societyId;
      const q = isAdmin
        ? query(collection(db, "support_tickets"), orderBy("created_at", "desc"), limit(50))
        : query(collection(db, "support_tickets"), where("created_by", "==", userId), limit(50));
      const snap = await getDocs(q);
      const list: Ticket[] = snap.docs
        .filter((d) => {
          if (isAdmin) return true;
          const docSoc = d.data()["society_id"];
          return resolvedSocId ? belongsToSociety(docSoc, resolvedSocId) : true;
        })
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            category: String(data["category"] ?? ""),
            description: String(data["description"] ?? ""),
            status: String(data["status"] ?? "open"),
            created_at: String(data["created_at"] ?? ""),
            created_email: typeof data["created_email"] === "string" ? data["created_email"] : null,
            image_path: typeof data["image_path"] === "string" ? data["image_path"] : null,
            society_id: typeof data["society_id"] === "string" ? data["society_id"] : null,
            society_name: typeof data["society_name"] === "string" ? data["society_name"] : null,
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      setTickets(list);
    } catch {
      setTickets([]);
    }
  };
  useEffect(() => { if (!loading && userId) void load(); }, [loading, userId, isAdmin, canRaise, societyId]);
  useEffect(() => { if (!file) { setPreview(""); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);

  if (loading) return <PageLoader title="Loading support…" />;
  if (!canRaise && !isAdmin) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3 text-[#13234a]">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <LifeBuoy className="size-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Technical Support</h1>
              <p className="text-sm text-muted-foreground">
                Support tickets can be submitted by the society President or Secretary.
              </p>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) return setMsg({ ok: false, text: "Please choose a JPG, PNG or WEBP picture." });
    if (f.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: "Picture must be 5 MB or smaller." });
    setMsg(null); setFile(f);
  };

  const submit = async () => {
    if (!type) return setMsg({ ok: false, text: "Please choose the type of help you need." });
    if (text.trim().length < 5) return setMsg({ ok: false, text: "Please describe the problem in a few words." });
    setBusy(true); setMsg(null);
    let image_path: string | null = null;
    if (file) {
      try {
        image_path = await uploadFirebaseScreenshot(file);
      } catch (error) {
        console.error("support screenshot upload failed", error);
        setBusy(false);
        return setMsg({ ok: false, text: "Could not upload the picture. Please try again." });
      }
    }
    try {
      const db = getFirebaseFirestore();
      const resolvedSocId = societyId ?? (userId ? (await fetchUserRole(userId)).societyId : null);
      if (!resolvedSocId) {
        setBusy(false);
        return setMsg({ ok: false, text: "No active society linked to this account." });
      }
      let resolvedSocName = societyName ?? null;
      if (!resolvedSocName) {
        const socSnap = await getDoc(doc(db, "societies", resolvedSocId)).catch(() => null);
        const n = socSnap?.exists() ? socSnap.data()["name"] : null;
        if (typeof n === "string" && n.trim()) resolvedSocName = n.trim();
      }
      await addDoc(collection(db, "support_tickets"), {
        society_id: resolvedSocId,
        ...(resolvedSocName ? { society_name: resolvedSocName } : {}),
        category: type,
        description: text.trim(),
        image_path,
        created_email: email,
        created_by: userId!,
        status: "open",
        created_at: new Date().toISOString(),
      });
      setBusy(false);
      setMsg({ ok: true, text: "Sent! Your request has been saved for the website developer." });
      setType(""); setText(""); setFile(null); void load();
    } catch (error) {
      let cleanupFailed = false;
      if (image_path?.startsWith("firebase/")) {
        try {
          await deleteFirebaseScreenshot(image_path);
        } catch (cleanupErr) {
          cleanupFailed = true;
          console.error("support screenshot cleanup failed", cleanupErr);
        }
      }
      console.error("support ticket create failed", error);
      setBusy(false);
      return setMsg({
        ok: false,
        text: cleanupFailed
          ? "Could not send the request, and the private screenshot could not be removed. Please contact support."
          : "Could not send the request. Please try again.",
      });
    }
  };

  const resolve = async (id: string) => {
    const db = getFirebaseFirestore();
    await updateDoc(doc(db, "support_tickets", id), { status: "resolved", resolved_at: new Date().toISOString() });
    void load();
  };
  const openShot = async (path: string) => {
    if (!path.startsWith("firebase/")) {
      setMsg({ ok: false, text: "Legacy screenshot is unavailable." });
      return;
    }

    const popup = window.open("about:blank", "_blank");
    if (!popup) return setMsg({ ok: false, text: "Allow pop-ups to view the screenshot." });
    try {
      const accessToken = await getSupportAccessToken();
      const response = await fetch(
        `${SUPPORT_SCREENSHOTS_ENDPOINT}?action=view&path=${encodeURIComponent(path)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) throw new Error(`Screenshot view failed with status ${response.status}.`);
      const objectUrl = URL.createObjectURL(await response.blob());
      popup.location.href = objectUrl;
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      popup.close();
      console.error("support screenshot view failed", error);
      setMsg({ ok: false, text: "Could not open the screenshot. Please try again." });
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-3 py-4 sm:px-4 md:px-10 md:py-8">
      <header className="rounded-3xl bg-gradient-to-br from-[#13234a] via-[#193168] to-[#122854] p-4 text-white shadow-md sm:p-5">
        <div className="flex items-center gap-3.5">
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 backdrop-blur">
            <LifeBuoy className="size-6 text-sky-200 animate-[spin_6s_linear_infinite]" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-200">Support Desk</p>
            <h1 className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-2xl">Technical Support</h1>
            <p className="mt-0.5 text-xs text-sky-100/85 sm:text-sm">Tell us what is wrong — the website developer gets it by email and in the app.</p>
          </div>
        </div>
      </header>

      {canRaise && <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-sm font-extrabold text-[#13234a] sm:text-base">1. What kind of help do you need?</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TYPES.map(({ label, icon: Icon, hint }) => {
            const on = type === label;
            return <button type="button" key={label} onClick={() => setType(label)} aria-pressed={on}
              className={`group rounded-2xl border p-3 text-left transition-all ${on ? "border-[#13234a] bg-sky-50 ring-2 ring-[#13234a]/20" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
              <Icon className={`size-5 ${on ? "text-[#13234a]" : "text-sky-600"}`} aria-hidden />
              <p className="mt-2 text-xs font-bold text-slate-900 sm:text-sm">{label}</p><p className="text-[11px] text-slate-500">{hint}</p>
            </button>;
          })}
        </div>
        <h2 className="mt-5 text-sm font-extrabold text-[#13234a] sm:text-base">2. Describe the problem</h2>
        <Textarea className="mt-2 min-h-28" maxLength={2000} placeholder="Example: When I click Save on the Payments page, nothing happens." value={text} onChange={(e) => setText(e.target.value)} />
        <h2 className="mt-5 text-sm font-extrabold text-[#13234a] sm:text-base">3. Add a screenshot (optional)</h2>
        {!preview ? <label className="mt-2 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/50 p-6 text-center transition hover:bg-sky-50"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
          <ImagePlus className="size-8 text-sky-600" aria-hidden /><span className="text-sm font-semibold text-[#13234a]">Tap to choose a picture</span><span className="text-xs text-slate-500">or drag it here · JPG, PNG, WEBP up to 5 MB</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </label> : <div className="relative mt-2 inline-block"><img src={preview} alt="Screenshot preview" className="max-h-56 rounded-xl border border-slate-200" /><Button size="icon" variant="secondary" className="absolute right-2 top-2" aria-label="Remove picture" onClick={() => setFile(null)}><X /></Button></div>}
        {msg && <p className={`mt-4 flex items-center gap-2 text-sm font-medium ${msg.ok ? "text-emerald-700" : "text-rose-600"}`}>{msg.ok && <CheckCircle2 className="size-4" aria-hidden />}{msg.text}</p>}
        <Button className="mt-5 w-full rounded-xl bg-[#13234a] text-white hover:bg-[#193168] sm:w-auto" size="lg" disabled={busy} onClick={submit}><Send className="size-4" aria-hidden />{busy ? "Sending…" : "Send to developer"}</Button>
      </section>}

      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-base font-extrabold text-[#13234a]">{isAdmin ? "All support requests" : "My requests"}</h2>
        {!tickets.length && <p className="mt-2 text-sm text-slate-500">No requests yet.</p>}
        <ul className="mt-3 space-y-3">{tickets.map((t) => <li key={t.id} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold text-slate-900">{t.category}</p>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${t.status === "resolved" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{t.status === "resolved" ? "Resolved" : "Open"}</span></div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{t.description}</p>
          <p className="mt-2 text-xs text-slate-500">
            {new Date(t.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
            {isAdmin && (t.society_name || t.society_id) ? ` · ${t.society_name ?? t.society_id}` : ""}
            {isAdmin && t.created_email ? ` · ${t.created_email}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">{t.image_path && <Button size="sm" variant="outline" className="rounded-xl" onClick={() => openShot(t.image_path!)}>View screenshot</Button>}
            {isAdmin && t.status !== "resolved" && <Button size="sm" className="rounded-xl bg-[#13234a] text-white hover:bg-[#193168]" onClick={() => resolve(t.id)}>Mark resolved</Button>}</div>
        </li>)}</ul>
      </section>
    </main>
  );
}
