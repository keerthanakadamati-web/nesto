import { createServerFn } from "@tanstack/react-start";
import { requireFirebaseAuth } from "@/integrations/firebase/auth-middleware";
import { fsGetDoc, fsListCollection } from "@/integrations/firebase/firestore-rest.server";
import { extractRole, belongsToSociety } from "@/lib/society-scope";

export const reminderServiceStatus = createServerFn({ method: "GET" })
  .middleware([requireFirebaseAuth])
  .handler(async ({ context }) => {
    const roleDoc = await fsGetDoc(context.firebaseToken, `user_roles/${context.userId}`).catch(() => null);
    const role = roleDoc ? extractRole(roleDoc) : null;
    if (!role || role === "resident") throw new Error("Committee access required.");
    const callerSocietyId = typeof roleDoc?.["society_id"] === "string" ? roleDoc["society_id"] : null;
    const allRuns = await fsListCollection(context.firebaseToken, "reminder_runs").catch(() => []);
    const runs = role === "admin" ? allRuns : allRuns.filter((r) => belongsToSociety(r["society_id"], callerSocietyId));
    const sorted = runs.sort((a, b) => String(b["started_at"] ?? "").localeCompare(String(a["started_at"] ?? "")));
    const latest = sorted[0] ?? null;
    const env = typeof process !== "undefined" ? process.env : {};
    return {
      configured: Boolean(env["GOOGLE_MAIL_API_KEY"] && env["LOVABLE_API_KEY"]),
      lastRun: latest
        ? {
            run_date: String(latest["run_date"] ?? ""),
            status: String(latest["status"] ?? ""),
            sent: Number(latest["sent"] ?? 0),
            failed: Number(latest["failed"] ?? 0),
            error: typeof latest["error"] === "string" ? latest["error"] : null,
          }
        : null,
    };
  });
