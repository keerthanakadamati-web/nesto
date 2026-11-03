import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { complaintCategories } from "@/lib/complaint-rules";

const input = z.object({ question: z.string().trim().min(1).max(1000) });

export type AssistantReply = {
  answer: string;
  link: string | null;
  complaint: { flatId: string; title: string; description: string; category: (typeof complaintCategories)[number] } | null;
};

// Read-only helper: every lookup runs as the signed-in user, so database rules decide what is visible.
export const askAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => input.parse(data))
  .handler(async ({ data, context }): Promise<AssistantReply> => {
    const sb = context.supabase;
    const roles = await sb.from("user_roles").select("role").eq("user_id", context.userId);
    const roleList = (roles.data ?? []).map((r) => r.role as string);
    const committee = roleList.some((r) => ["admin", "president", "secretary"].includes(r));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [accounts, complaints, announcements, proposals, myFlats] = await Promise.all([
      sb.from("flat_accounts").select("id, flat_number, resident_name, current_month_amount, previous_outstanding, outstanding, advance_credit, status"),
      sb.from("complaints").select("id, flat_id, title, category, status, priority, submitted_at").order("submitted_at", { ascending: false }).limit(30),
      sb.from("announcements").select("title, description, event_date, category").eq("published", true).order("event_date", { ascending: false }).limit(5),
      committee ? sb.from("change_proposals").select("module, action, status, submitted_at").eq("status", "pending").limit(30) : Promise.resolve({ data: [] }),
      sb.from("flats").select("id, flat_number").eq("resident_user_id", context.userId),
    ]);
    const directory = await sb.from("society_directory").select("name, category, phone, role_note, availability, contract_no").order("category").limit(100);
    const facts = {
      today,
      roles: roleList.length ? roleList : ["owner"],
      own_flats: myFlats.data ?? [],
      flat_accounts: accounts.data ?? [],
      complaints: complaints.data ?? [],
      announcements: announcements.data ?? [],
      pending_approvals: proposals.data ?? [],
      emergency_directory: directory.data ?? [],
    };
    const { generateResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
    try {
      const res = await generateResponse({
        model: "openai/gpt-6-astra",
        instructions: `You are the helper for LABANYA ENCLAVE apartment society app. Reply in the same language as the user (English, Telugu or Hindi), in 1-3 short simple sentences. Use only the FACTS JSON; never invent numbers. Amounts are Indian Rupees (₹). If the user describes a problem they want to report, fill "complaint" with flatId from own_flats (first one if unsure; null complaint if own_flats is empty), a short title, the description in their words, and a category from: ${complaintCategories.join(", ")}. For phone numbers of watchman, security, plumber, electrician, lift, hospital, police or any other contact, answer from emergency_directory with the name, phone number and availability; if not listed, say it is not added yet and set link to /directory. Otherwise complaint is null. You cannot change any record; for approvals, payments or announcements, point to the page. "link" must be one of: /my-maintenance, /my-payments, /complaints, /announcements, /approvals, /maintenance, /payments, /dashboard, /directory, or null.\nFACTS: ${JSON.stringify(facts)}`,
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
      const parsed = JSON.parse(text) as AssistantReply;
      if (parsed.complaint && !(myFlats.data ?? []).some((f) => f.id === parsed.complaint?.flatId)) parsed.complaint = null;
      return parsed;
    } catch (error) {
      if (error instanceof GatewayError && error.httpStatus === 402) return { answer: "The helper is resting because this month's AI allowance is used up. Please try again later.", link: null, complaint: null };
      console.error(error);
      return { answer: "Sorry, I could not answer just now. Please try again.", link: null, complaint: null };
    }
  });
