import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const listComplaints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const access = await context.supabase.rpc("has_permission", { _permission: "admin.read" });
    const roles = await context.supabase.from("user_roles").select("role").eq("user_id", context.userId);
    if (access.error || roles.error) throw new Error("Could not check complaint access.");
    if (!access.data && roles.data.some((r) => r.role === "treasurer")) return { allowed: false, committee: false, complaints: [], events: [], proposals: [], flats: [], notifications: [], photos: [] };
    const [complaints, events, flats, proposals, notifications] = await Promise.all([
      context.supabase.from("complaints").select("*").order("submitted_at", { ascending: false }),
      context.supabase.from("complaint_events").select("*").order("occurred_at"),
      context.supabase.from("flats").select("id, flat_number"),
      access.data ? context.supabase.from("change_proposals").select("*").eq("module", "complaints").order("submitted_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
      context.supabase.from("complaint_notifications").select("*").order("created_at", { ascending: false }),
    ]);
    if (complaints.error || events.error || flats.error || proposals.error || notifications.error) throw new Error("Could not load complaints. Please try again.");
    const photos: { complaintId: string; url: string; name: string }[] = [];
    for (const complaint of complaints.data) {
      const prefix = `${complaint.id}/${complaint.owner_id}`;
      const files = await context.supabase.storage.from("complaint-photos").list(prefix);
      if (files.error) throw new Error("Could not load complaint photos.");
      for (const file of files.data) {
        const signed = await context.supabase.storage.from("complaint-photos").createSignedUrl(`${prefix}/${file.name}`, 300);
        if (signed.error) throw new Error("Could not open a complaint photo.");
        photos.push({ complaintId: complaint.id, name: file.name, url: signed.data.signedUrl });
      }
    }
    return { allowed: true, committee: !!access.data, complaints: complaints.data, events: events.data, flats: flats.data, proposals: proposals.data ?? [], notifications: notifications.data, photos };
  });