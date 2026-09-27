import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  flatId: z.string().uuid(),
  email: z.string().email(),
  password: z.string().min(6),
});

export const createResidentLogin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin");

    if (!roles || roles.length === 0) {
      throw new Error("Only committee admins can create resident logins.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
    });

    if (createError || !created?.user) {
      throw new Error(createError?.message || "Could not create the resident login.");
    }

    const residentId = created.user.id;

    const { error: roleError } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: residentId, role: "resident" });
    if (roleError) throw new Error(roleError.message);

    const { error: linkError } = await supabaseAdmin
      .from("flats")
      .update({ resident_user_id: residentId })
      .eq("id", data.flatId);
    if (linkError) throw new Error(linkError.message);

    return { ok: true, email: data.email };
  });
