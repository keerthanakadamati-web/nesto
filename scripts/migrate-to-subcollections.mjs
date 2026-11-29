import { cert, getApps, initializeApp } from "firebase-admin/app";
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

const SCOPED_COLLECTIONS = [
  "flats",
  "payments",
  "expenses",
  "expense_attachments",
  "maintenance_bills",
  "maintenance_rates",
  "fund_years",
  "announcements",
  "complaints",
  "complaint_events",
  "resident_messages",
  "change_proposals",
  "change_audit",
  "society_directory",
  "society_polls",
  "society_poll_options",
  "society_poll_votes",
  "society_equipment",
  "equipment_service_logs",
  "society_files",
  "legal_documents",
  "flat_registrations",
  "recurring_expenses",
  "recurring_entries",
];

function resolveSocietyId(data, flatSocietyById) {
  if (typeof data["society_id"] === "string" && data["society_id"].trim()) {
    return data["society_id"].trim();
  }
  if (typeof data["flat_id"] === "string" && flatSocietyById.has(data["flat_id"])) {
    return flatSocietyById.get(data["flat_id"]);
  }
  return "s1";
}

async function run() {
  const societiesSnap = await db.collection("societies").get();
  const validSocieties = new Set(societiesSnap.docs.map((d) => d.id));
  console.log(`Found ${validSocieties.size} societies: ${[...validSocieties].join(", ")}`);

  // 1. Seed society_slugs/{slug} O(1) lookup docs
  for (const sDoc of societiesSnap.docs) {
    const s = sDoc.data();
    const slug = typeof s["slug"] === "string" ? s["slug"].trim().toLowerCase() : "";
    if (slug) {
      await db.collection("society_slugs").doc(slug).set(
        { society_id: sDoc.id, name: s["name"] ?? "", code: s["code"] ?? sDoc.id },
        { merge: true },
      );
    }
  }

  // Build flat -> society_id map first so child docs without society_id route accurately.
  const flatsSnap = await db.collection("flats").get();
  const flatSocietyById = new Map();
  for (const d of flatsSnap.docs) {
    const sid = typeof d.data()["society_id"] === "string" && d.data()["society_id"].trim() ? d.data()["society_id"].trim() : "s1";
    flatSocietyById.set(d.id, sid);
  }

  const summary = [];

  // 2. Copy all root collections into societies/{societyId}/{col}
  for (const colName of SCOPED_COLLECTIONS) {
    const rootSnap = await db.collection(colName).get();
    if (rootSnap.empty) {
      summary.push({ collection: colName, root: 0, copied: 0 });
      continue;
    }

    const countsBySoc = new Map();
    let batch = db.batch();
    let ops = 0;

    for (const d of rootSnap.docs) {
      const data = d.data();
      const sid = resolveSocietyId(data, flatSocietyById);
      const targetRef = db.collection("societies").doc(sid).collection(colName).doc(d.id);
      batch.set(targetRef, { ...data, society_id: sid }, { merge: true });
      ops += 1;
      countsBySoc.set(sid, (countsBySoc.get(sid) ?? 0) + 1);
      if (ops >= 400) {
        await batch.commit();
        batch = db.batch();
        ops = 0;
      }
    }
    if (ops > 0) await batch.commit();

    // Verify subcollection counts match
    let verifiedTotal = 0;
    for (const [sid, expected] of countsBySoc.entries()) {
      const subSnap = await db.collection("societies").doc(sid).collection(colName).count().get();
      const actual = subSnap.data().count;
      verifiedTotal += actual;
      if (actual < expected) {
        throw new Error(`Verification mismatch for societies/${sid}/${colName}: expected >= ${expected}, got ${actual}`);
      }
    }
    summary.push({
      collection: colName,
      root: rootSnap.size,
      copied: rootSnap.size,
      verifiedTotal,
      breakdown: Object.fromEntries(countsBySoc),
    });
  }

  // 3. Copy society_board/{sid} -> societies/{sid}/board/current
  const boardSnap = await db.collection("society_board").get();
  for (const d of boardSnap.docs) {
    const sid = typeof d.data()["society_id"] === "string" && d.data()["society_id"].trim() ? d.data()["society_id"].trim() : d.id;
    await db.collection("societies").doc(sid).collection("board").doc("current").set({ ...d.data(), society_id: sid }, { merge: true });
  }

  // 4. Ensure legacy society_settings/current is present on societies/s1/settings/current if not already set
  const legacySettings = await db.collection("society_settings").doc("current").get();
  if (legacySettings.exists) {
    const s1SettingsRef = db.collection("societies").doc("s1").collection("settings").doc("current");
    const s1Settings = await s1SettingsRef.get();
    if (!s1Settings.exists) {
      await s1SettingsRef.set({ ...legacySettings.data(), society_id: "s1" }, { merge: true });
    }
  }

  console.table(summary.map(({ collection, root, copied, verifiedTotal }) => ({ collection, root, copied, verifiedTotal: verifiedTotal ?? 0 })));
  console.log("Migration and count verification complete.");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
