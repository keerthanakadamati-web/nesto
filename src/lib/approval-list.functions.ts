import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
export const listApprovalHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: proposals, error }, { data: audit, error: auditError }] = await Promise.all([
      context.supabase.from("change_proposals").select("*").order("submitted_at", { ascending: false }),
      context.supabase.from("change_audit").select("*").order("occurred_at"),
    ]);
    if (error || auditError) throw new Error("Could not load approval history.");
    return { proposals: proposals ?? [], audit: audit ?? [] };
  });