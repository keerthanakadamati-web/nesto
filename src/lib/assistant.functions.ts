import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { belongsToSociety, extractRole } from "@/lib/society-scope";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { fsGetDoc, fsListCollection } from "@/integrations/firebase/firestore-rest.server";
import { complaintCategories } from "@/lib/complaint-rules";

const input = z.object({ question: z.string().trim().min(1).max(1000) });

// Every page Naina may send people to. "committee" pages are only offered to committee roles.
export const assistantSections: { path: string; label: string; about: string; committee?: boolean }[] = [
  { path: "/dashboard", label: "Dashboard", about: "overview of dues, collections and alerts" },
  { path: "/my-flat", label: "My Flat", about: "your flat details" },
  { path: "/my-maintenance", label: "My Maintenance", about: "your monthly dues and statement" },
  { path: "/my-payments", label: "My Payments", about: "your payments and receipts download" },
  { path: "/my-tenants", label: "My Tenants", about: "your tenant details" },
  { path: "/complaints", label: "Complaints", about: "raise and track complaints" },
  { path: "/announcements", label: "Announcements", about: "notices, events and meetings" },
  { path: "/polls", label: "Polls & Voting", about: "vote in society polls" },
  { path: "/directory", label: "Emergency Directory", about: "watchman, plumber, electrician, hospital and other phone numbers" },
  { path: "/documents", label: "Documents", about: "society files: agreements, AMC contracts, bills, certificates, minutes" },
  { path: "/equipment", label: "Equipment & AMC", about: "lift, motor, generator service log and AMC dates" },
  { path: "/profile", label: "Profile", about: "your name and password" },
  { path: "/flats", label: "Flats & Residents", about: "all flats, owners, tenants and logins", committee: true },
  { path: "/maintenance", label: "Maintenance", about: "maintenance of all flats", committee: true },
  { path: "/payments", label: "Payments", about: "record and confirm payments, UPI setup", committee: true },
  { path: "/expenses", label: "Expenses", about: "society expenses and bills", committee: true },
  { path: "/fund", label: "Corpus Fund", about: "society fund balance and history", committee: true },
  { path: "/dashboard", label: "Dashboard reports (below the graph)", about: "monthly/yearly financial report PDF and CSV downloads", committee: true },
  { path: "/approvals", label: "Approvals", about: "pending approvals and history", committee: true },
  { path: "/settings", label: "Settings", about: "maintenance rate and reminder settings", committee: true },
];

export type AssistantReply = {
  answer: string;
  link: string | null;
  linkLabel?: string | null;
  complaint: { flatId: string; title: string; description: string; category: (typeof complaintCategories)[number] } | null;
};

// Read-only helper: every lookup runs as the signed-in user, so database rules decide what is visible.
export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data, context }): Promise<AssistantReply> => {
    const token = context.firebaseToken;
    const roleDoc = await fsGetDoc(token, `user_roles/${context.userId}`).catch(() => null);
    const role = extractRole(roleDoc);
    const roleList = [role];
    const committee = ["admin", "president", "secretary"].includes(role);
    const anyCommittee = role !== "resident";
    const sections = assistantSections.filter((x) => !x.committee || anyCommittee);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const societyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"] : null;

    const [rawFlats, rawComplaints, rawAnnouncements, rawProposals, societyDoc, rawDirectory, rawFiles, rawReports] =
      await Promise.all([
        fsListCollection(token, "flats").catch(() => []),
        fsListCollection(token, "complaints").catch(() => []),
        fsListCollection(token, "announcements").catch(() => []),
        committee ? fsListCollection(token, "change_proposals").catch(() => []) : Promise.resolve([]),
        societyId ? fsGetDoc(token, `societies/${societyId}`).catch(() => null) : Promise.resolve(null),
        fsListCollection(token, "society_directory").catch(() => []),
        fsListCollection(token, "society_files").catch(() => []),
        anyCommittee ? fsListCollection(token, "financial_reports").catch(() => []) : Promise.resolve([]),
      ]);

    const allFlats = rawFlats.filter((f) => belongsToSociety(f["society_id"], societyId));
    const allComplaints = rawComplaints.filter((c) => belongsToSociety(c["society_id"], societyId));
    const allAnnouncements = rawAnnouncements.filter((a) => belongsToSociety(a["society_id"], societyId));
    const allProposals = rawProposals.filter((p) => belongsToSociety(p["society_id"], societyId));
    const directory = rawDirectory.filter((d) => belongsToSociety(d["society_id"], societyId));
    const files = rawFiles.filter((f) => belongsToSociety(f["society_id"], societyId));
    const reports = rawReports.filter((r) => belongsToSociety(r["society_id"], societyId));

    const societyName = (typeof societyDoc?.["name"] === "string" ? societyDoc["name"].trim() : "") || "your apartment society";
    const myFlats = allFlats
      .filter((f) => f["resident_user_id"] === context.userId)
      .map((f) => ({ id: String(f["id"]), flat_number: String(f["flat_number"] ?? "") }));
    const financeFlats = allFlats.map((f) => ({ id: String(f["id"]), flat_number: String(f["flat_number"] ?? ""), society_id: f["society_id"] }));

    const facts = {
      society_name: societyName,
      app_sections: sections.map(({ path, label, about }) => ({ path, label, about })),
      documents_on_documents_page: files.slice(0, 80),
      financial_reports_on_reports_page: reports.slice(0, 20),
      today,
      roles: roleList,
      own_flats: myFlats,
      flat_accounts: committee ? allFlats : role === "treasurer" ? financeFlats : myFlats,
      complaints: (committee ? allComplaints : allComplaints.filter((c) => c["owner_id"] === context.userId)).slice(0, 30),
      announcements: allAnnouncements.filter((a) => a["published"] === true).slice(0, 5),
      pending_approvals: allProposals.filter((p) => p["status"] === "pending").slice(0, 30),
      emergency_directory: directory.slice(0, 100),
    };
function localAssistantReply(
  question: string,
  facts: {
    society_name: string;
    app_sections: { path: string; label: string; about: string }[];
    documents_on_documents_page: Array<Record<string, unknown>>;
    financial_reports_on_reports_page: Array<Record<string, unknown>>;
    own_flats: { id: string; flat_number: string }[];
    flat_accounts: Array<Record<string, unknown>>;
    complaints: Array<Record<string, unknown>>;
    announcements: Array<Record<string, unknown>>;
    pending_approvals: Array<Record<string, unknown>>;
    emergency_directory: Array<Record<string, unknown>>;
  },
  sections: { path: string; label: string; about: string }[],
  myFlats: { id: string; flat_number: string }[],
): AssistantReply {
  const q = question.toLowerCase();
  const pick = (path: string) => sections.find((s) => s.path === path) ?? null;
  const reply = (answer: string, path: string | null): AssistantReply => {
    const sec = path ? pick(path) : null;
    return { answer, link: sec ? sec.path : null, linkLabel: sec ? sec.label : null, complaint: null };
  };

  if (/phone|number|contact|watchman|security|plumber|electrician|hospital|police|carpenter|lift|directory|emergency/.test(q)) {
    const match = facts.emergency_directory.find((d) => {
      const hay = `${String(d["role"] ?? "")} ${String(d["name"] ?? "")} ${String(d["notes"] ?? "")}`.toLowerCase();
      return q.split(/\s+/).some((w) => w.length > 2 && hay.includes(w));
    });
    if (match) {
      return reply(
        `${String(match["name"] ?? match["role"] ?? "Contact")}: ${String(match["phone"] ?? "No phone listed")}${match["notes"] ? ` (${String(match["notes"])})` : ""}. Would you like me to open the Emergency Directory?`,
        "/directory",
      );
    }
    return reply(
      facts.emergency_directory.length
        ? `There are ${facts.emergency_directory.length} contacts in the Emergency Directory, though none matched directly. Would you like me to open the Emergency Directory?`
        : "No emergency contacts have been added yet. Would you like me to open the Emergency Directory so you can check or add contacts?",
      "/directory",
    );
  }

  if (/approval|approve|pending/.test(q) && pick("/approvals")) {
    const count = facts.pending_approvals.length;
    return reply(
      count
        ? `There ${count === 1 ? "is 1 pending approval" : `are ${count} pending approvals`} waiting for review. Would you like me to open Approvals?`
        : "There are no pending approvals right now. Would you like me to open the Approvals page?",
      "/approvals",
    );
  }

  if (/complaint|issue|problem|leak|broken|repair/.test(q)) {
    const open = facts.complaints.filter((c) => c["status"] !== "resolved" && c["status"] !== "closed").length;
    if (/report|raise|new|submit|file/.test(q) && myFlats[0]) {
      return {
        answer: `I've prepared a complaint draft for Flat ${myFlats[0].flat_number}. Please review and submit it below, or let me know if you'd like me to open Complaints.`,
        link: "/complaints",
        linkLabel: "Complaints",
        complaint: {
          flatId: myFlats[0].id,
          title: question.slice(0, 80),
          description: question,
          category: "Other",
        },
      };
    }
    const latest = facts.complaints[0];
    const detail = latest ? ` Latest: "${String(latest["title"] ?? "Complaint")}" (${String(latest["status"] ?? "open")}).` : "";
    return reply(
      `There ${open === 1 ? "is 1 open complaint" : `are ${open} open complaints`} (${facts.complaints.length} total visible to you).${detail} Would you like me to open Complaints?`,
      "/complaints",
    );
  }

  if (/announce|notice|meeting|event/.test(q)) {
    const latest = facts.announcements[0];
    return reply(
      latest
        ? `Latest announcement: "${String(latest["title"] ?? "Notice")}". (${facts.announcements.length} published). Would you like me to open Announcements?`
        : "There are no published announcements right now. Would you like me to open Announcements?",
      "/announcements",
    );
  }

  if (/poll|vote/.test(q)) return reply("Society polls let residents vote on community decisions. Would you like me to open Polls & Voting?", "/polls");
  if (/pay|upi|receipt|maintenance|due|bill/.test(q)) {
    const path = pick("/my-payments") ? "/my-payments" : "/payments";
    const label = pick("/my-payments") ? "My Payments" : "Payments";
    const flatList = myFlats.length ? `Your linked flat${myFlats.length === 1 ? " is" : "s are"} ${myFlats.map((f) => f.flat_number).join(", ")}. ` : "";
    return reply(
      `${flatList}There ${facts.flat_accounts.length === 1 ? "is 1 flat record" : `are ${facts.flat_accounts.length} flat records`} in ${facts.society_name}. Would you like me to open ${label}?`,
      path,
    );
  }
  if (/expense|spend|fund|corpus/.test(q)) {
    const path = pick("/expenses") ? "/expenses" : "/fund";
    const label = path === "/expenses" ? "Expenses" : "Corpus Fund";
    return reply(`You can track society spending and reserves in Expenses and Corpus Fund. Would you like me to open ${label}?`, path);
  }
  if (/document|file|report|amc|equipment|lift|generator/.test(q)) {
    if (/amc|equipment|generator|motor/.test(q)) return reply("Equipment & AMC tracks lift, motor, and generator service dates. Would you like me to open Equipment & AMC?", "/equipment");
    return reply(
      `There are ${facts.documents_on_documents_page.length} society files and ${facts.financial_reports_on_reports_page.length} financial reports available. Would you like me to open Documents?`,
      "/documents",
    );
  }
  if (/flat|resident|tenant|owner/.test(q)) {
    const path = pick("/flats") ? "/flats" : "/my-flat";
    const label = path === "/flats" ? "Flats & Residents" : "My Flat & Maintenance";
    const flatList = myFlats.length ? ` Your flat${myFlats.length === 1 ? "" : "s"}: ${myFlats.map((f) => f.flat_number).join(", ")}.` : "";
    return reply(`There ${facts.flat_accounts.length === 1 ? "is 1 flat" : `are ${facts.flat_accounts.length} flats`} visible in ${facts.society_name}.${flatList} Would you like me to open ${label}?`, path);
  }
  if (/setting|reminder|profile|password/.test(q)) {
    const path = pick("/settings") ? "/settings" : "/profile";
    const label = path === "/settings" ? "Settings" : "Profile";
    return reply(`You can update your profile or password in Profile, and society settings in Settings. Would you like me to open ${label}?`, path);
  }

  const matchedSection = sections.find(
    (s) => q.includes(s.label.toLowerCase()) || s.about.toLowerCase().split(/[\s,]+/).some((w) => w.length > 3 && q.includes(w)),
  );
  if (matchedSection) {
    return reply(`${matchedSection.label} covers ${matchedSection.about}. Would you like me to open ${matchedSection.label}?`, matchedSection.path);
  }

  return reply(
    `I'm Naina, your ${facts.society_name} assistant. Ask me about your flat, maintenance dues, payments, complaints, announcements, or emergency contacts, and I'll share the details and offer to take you to the right page.`,
    null,
  );
}

    const systemPrompt = `You are Naina, the friendly female voice assistant for ${societyName} apartment society app. Reply in the same language as the user (English, Telugu or Hindi), in 1-3 short simple sentences. Always use feminine first-person grammar in all languages (for example, in Hindi use feminine forms like "बता रही हूँ", "कर सकती हूँ", never masculine forms like "बता रहा हूँ" or "कर सकता हूँ"). Use only the FACTS JSON; never invent numbers. Amounts are Indian Rupees (₹). FIRST, always give the concrete details answering what they asked (e.g. actual flat number, phone number, announcement title, complaint status, pending approval count, document title). THEN, at the end, ask if they would like you to redirect/open the relevant page or section for them (e.g. "Would you like me to open Payments?"), and set "link" to that section path from app_sections (or null if no redirect is needed). If the user describes a problem they want to report, fill "complaint" with flatId from own_flats (first one if unsure; null complaint if own_flats is empty), a short title, the description in their words, and a category from: ${complaintCategories.join(", ")}. For phone numbers of watchman, security, plumber, electrician, lift, hospital, police or any other contact, answer from emergency_directory with the name, phone number and availability; if not listed, say it is not added yet and set link to /directory. Otherwise complaint is null. You cannot change any record. "link" must be a path from app_sections or null.\nFACTS: ${JSON.stringify(facts)}`;

    const finalize = (parsed: AssistantReply): AssistantReply => {
      if (parsed.complaint && !myFlats.some((f) => f.id === parsed.complaint?.flatId)) parsed.complaint = null;
      const sec = sections.find((x) => x.path === parsed.link);
      parsed.link = sec ? sec.path : null;
      parsed.linkLabel = sec ? sec.label : null;
      return parsed;
    };

    const geminiKey = process.env["GEMINI_API_KEY"];
    if (geminiKey) {
      try {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: data.question }] }],
              generationConfig: { responseMimeType: "application/json" },
            }),
          },
        );
        if (gRes.ok) {
          const gJson = (await gRes.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
          const text = gJson.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          if (text) return finalize(JSON.parse(text) as AssistantReply);
        }
      } catch (e) {
        console.error("Gemini assistant error:", e);
      }
    }

    if (process.env["LOVABLE_API_KEY"]) {
      const { generateResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
      try {
        const res = await generateResponse({
          model: "openai/gpt-6-astra",
          instructions: systemPrompt,
          input: data.question,
          text: {
            format: {
              type: "json_schema",
              name: "reply",
              strict: true,
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["answer", "link", "complaint"],
                properties: {
                  answer: { type: "string" },
                  link: { type: ["string", "null"] },
                  complaint: {
                    anyOf: [
                      { type: "null" },
                      { type: "object", additionalProperties: false, required: ["flatId", "title", "description", "category"], properties: { flatId: { type: "string" }, title: { type: "string" }, description: { type: "string" }, category: { type: "string", enum: [...complaintCategories] } } },
                    ],
                  },
                },
              },
            },
          },
        });
        let text = "";
        for (const o of res.output ?? []) if (o.type === "message") for (const c of o.content) if (c.type === "output_text") text += c.text;
        return finalize(JSON.parse(text) as AssistantReply);
      } catch (error) {
        if (error instanceof GatewayError && error.httpStatus === 402) return { answer: "The helper is resting because this month's AI allowance is used up. Please try again later.", link: null, complaint: null };
        console.error(error);
      }
    }

    return localAssistantReply(data.question, facts, sections, myFlats);
  });
