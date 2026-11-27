import { applicationDefault, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createClient } from "@supabase/supabase-js";

const PROJECT_ID = "nestin-dc3c1";
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--apply") || args.length > 1) {
  throw new Error("Usage: node scripts/migrate-supabase-users-to-firebase.mjs [--apply]");
}
const apply = args.includes("--apply");
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the local environment.");
}

const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const firebaseApp = initializeApp({
  credential: applicationDefault(),
  projectId: PROJECT_ID,
});
const firebaseAuth = getAuth(firebaseApp);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function listSupabaseUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Could not list Supabase users: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < 200) return users;
  }
}

async function getFirebaseUser(uid, email) {
  try {
    return await firebaseAuth.getUser(uid);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }

  try {
    const byEmail = await firebaseAuth.getUserByEmail(email);
    throw new Error(`Email already belongs to a different Firebase UID (${byEmail.uid}).`);
  } catch (error) {
    if (error.code === "auth/user-not-found") return null;
    throw error;
  }
}

try {
  const users = await listSupabaseUsers();
  let created = 0;
  let existing = 0;

  for (const user of users) {
    if (!uuidPattern.test(user.id)) {
      throw new Error("A Supabase account has a non-UUID ID; refusing to change user identity mappings.");
    }
    const email = user.email?.trim().toLowerCase();
    if (!email) throw new Error("A Supabase account has no email address; migrate it manually.");

    const firebaseUser = await getFirebaseUser(user.id, email);
    if (firebaseUser && firebaseUser.email?.toLowerCase() !== email) {
      throw new Error("A Firebase UID already exists with a different email; review it before proceeding.");
    }

    if (firebaseUser) {
      existing++;
      const currentClaims = firebaseUser.customClaims ?? {};
      if (currentClaims.role !== "authenticated" && apply) {
        await firebaseAuth.setCustomUserClaims(user.id, {
          ...currentClaims,
          role: "authenticated",
        });
      }
      continue;
    }

    created++;
    if (!apply) continue;

    const createdUser = await firebaseAuth.createUser({
      uid: user.id,
      email,
      emailVerified: Boolean(user.email_confirmed_at),
      ...(typeof user.user_metadata?.full_name === "string"
        ? { displayName: user.user_metadata.full_name }
        : {}),
      disabled: Boolean(user.banned_until && new Date(user.banned_until) > new Date()),
    });
    await firebaseAuth.setCustomUserClaims(createdUser.uid, { role: "authenticated" });
  }

  console.log(
    `${apply ? "Applied" : "Dry run"}: ${users.length} Supabase accounts checked; ` +
      `${created} would be created; ${existing} already exist in Firebase.`,
  );
  if (!apply) console.log("No accounts or passwords were changed. Re-run with --apply to provision accounts.");
  else console.log("No passwords were copied. Users must use Firebase password-reset emails to set Firebase passwords.");
} finally {
  await deleteApp(firebaseApp);
}
