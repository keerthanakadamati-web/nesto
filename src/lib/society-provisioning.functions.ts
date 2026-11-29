import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import {
  adminAuthSetCustomClaims,
  adminFsGetDoc,
  adminFsListCollection,
  adminFsPatchDoc,
} from "@/integrations/firebase/admin-rest.server";
import { nextSocietyCode } from "@/lib/society-code";
import { extractRole } from "@/lib/society-scope";

const provisionSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(60),
  city: z.string().trim().max(80).optional(),
  totalFlats: z.number().int().min(0).max(5000),
  presidentName: z.string().trim().max(120).optional(),
  presidentEmail: z.string().trim().email().optional().or(z.literal("")),
  monthlyAmount: z.number().positive().max(100000000).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
});

export const provisionSociety = createServerFn({ method: "POST" })
  .middleware([requireFirebaseAuth])
  .inputValidator((data: unknown) => provisionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const callerDoc = await adminFsGetDoc(`user_roles/${context.userId}`);
    if (!callerDoc || extractRole(callerDoc) !== "admin") {
      throw new Error("Only SadanCloud administrators can provision societies.");
    }

    const cleanSlug = data.slug
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!cleanSlug) throw new Error("Please enter a valid web name.");

    const existingSlug = await adminFsGetDoc(`society_slugs/${cleanSlug}`);
    if (existingSlug) {
      throw new Error(`Web name "${cleanSlug}" is already in use.`);
    }

    const societies = await adminFsListCollection("societies");
    const code = nextSocietyCode(societies.map((s) => String(s["code"] ?? "")));
    const now = new Date().toISOString();
    const monthlyAmount = data.monthlyAmount ?? 1500;
    const dueDay = data.dueDay ?? 1;

    await Promise.all([
      adminFsPatchDoc(`societies/${code}`, {
        code,
        name: data.name,
        slug: cleanSlug,
        city: data.city || null,
        total_flats: data.totalFlats,
        president_name: data.presidentName || null,
        president_email: data.presidentEmail || null,
        status: "active",
        created_at: now,
        updated_at: now,
      }),
      adminFsPatchDoc(`society_slugs/${cleanSlug}`, {
        society_id: code,
        code,
        name: data.name,
        updated_at: now,
      }),
      adminFsPatchDoc(`societies/${code}/settings/current`, {
        society_id: code,
        society_name: data.name,
        monthly_amount: monthlyAmount,
        due_day: dueDay,
        fy_start_month: 4,
        reminders_enabled: false,
        reminder_start_day: 10,
        reminder_time: "09:00:00",
        reminder_timezone: "Asia/Kolkata",
        payment_notifications: true,
        updated_at: now,
      }),
      adminFsPatchDoc(`societies/${code}/maintenance_rates/1900-01`, {
        society_id: code,
        effective_month: "1900-01-01",
        monthly_amount: monthlyAmount,
        due_day: dueDay,
        fy_start_month: 4,
        updated_at: now,
      }),
    ]);

    if (data.presidentEmail) {
      const profiles = await adminFsListCollection("profiles");
      const match = profiles.find(
        (p) => String(p["email"] ?? "").toLowerCase() === data.presidentEmail!.toLowerCase(),
      );
      if (match) {
        const presUid = String(match["user_id"] ?? match["id"] ?? "");
        if (presUid) {
          await adminFsPatchDoc(`user_roles/${presUid}`, {
            user_id: presUid,
            role: "president",
            roles: ["president"],
            society_id: code,
            updated_at: now,
          });
          await adminAuthSetCustomClaims(presUid, { role: "president", society_id: code });
        }
      }
    }

    return {
      societyId: code,
      code,
      slug: cleanSlug,
      url: `https://sadan.cloud/${cleanSlug}`,
    };
  });
