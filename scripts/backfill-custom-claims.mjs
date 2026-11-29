import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const rawSa = process.env["FIREBASE_SERVICE_ACCOUNT_JSON"] || process.env["GOOGLE_SERVICE_ACCOUNT_JSON"];
if (!rawSa) {
  console.error("Missing FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_SERVICE_ACCOUNT_JSON.");
  process.exit(1);
}

const sa = JSON.parse(rawSa);
if (!getApps().length) {
  initializeApp({ credential: cert(sa), projectId: sa.project_id || process.env["VITE_FIREBASE_PROJECT_ID"] || "nestin-dc3c1" });
}

const db = getFirestore();
const auth = getAuth();

const ROLE_ORDER = ["admin", "president", "secretary", "treasurer", "resident"];
function pickRole(data) {
  const list = [];
  if (typeof data["role"] === "string") list.push(data["role"]);
  if (Array.isArray(data["roles"])) {
    for (const r of data["roles"]) if (typeof r === "string") list.push(r);
  }
  for (const r of ROLE_ORDER) if (list.includes(r)) return r;
  return "resident";
}

async function run() {
  const rolesSnap = await db.collection("user_roles").get();
  let updated = 0;
  let skipped = 0;

  for (const docSnap of rolesSnap.docs) {
    const data = docSnap.data();
    const uid = typeof data["user_id"] === "string" && data["user_id"] ? data["user_id"] : docSnap.id;
    const role = pickRole(data);
    const societyId = typeof data["society_id"] === "string" && data["society_id"].trim() ? data["society_id"].trim() : null;

    try {
      const user = await auth.getUser(uid);
      const existing = user.customClaims ?? {};
      if (existing["role"] === role && (existing["society_id"] ?? null) === societyId) {
        skipped += 1;
        continue;
      }
      await auth.setCustomUserClaims(uid, {
        ...existing,
        role,
        ...(societyId ? { society_id: societyId } : { society_id: null }),
      });
      updated += 1;
    } catch (err) {
      console.warn(`Skipped ${uid}: ${err instanceof Error ? err.message : String(err)}`);
      skipped += 1;
    }
  }

  console.log(`Custom claims backfill complete: ${updated} updated, ${skipped} unchanged/skipped.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
