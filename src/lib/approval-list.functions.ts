import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
export const listApprovalHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: roles, error: roleError } = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    if (roleError) throw new Error("Could not check history access.");
    if (!roles?.some(({ role }) => ["admin", "president", "secretary", "treasurer"].includes(role))) return { allowed: false, proposals: [], audit: [] };
    const [{ data: proposals, error }, { data: audit, error: auditError }] = await Promise.all([
      context.supabase.from("change_proposals").select("*").order("submitted_at", { ascending: false }),
      context.supabase.from("change_audit").select("*").order("occurred_at"),
    ]);
    if (error || auditError) throw new Error("Could not load approval history.");
    return { allowed: true, proposals: proposals ?? [], audit: audit ?? [] };
  });