import { beforeAll, describe, expect, test } from "bun:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdir, writeFile } from "node:fs/promises";

const url = process.env["SUPABASE_URL"];
const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
describe.skipIf(!url || !secret || !key)("live elected-member announcement access", () => {
  let admin: SupabaseClient;
  let society: string;
  let elected: string;
  let general: string;
  let notice: string;
  let recipients: string[];
  async function login(id: string) {
    if (!url || !key) throw new Error("Missing test configuration");
    const account = await admin.auth.admin.getUserById(id);
    const email = account.data.user?.email;
    if (!email) throw new Error("Missing owner login");
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const token = link.data.properties?.hashed_token;
    if (link.error || !token) throw new Error("Cannot prepare test sign-in");
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await client.auth.verifyOtp({ token_hash: token, type: "magiclink" });
    if (signed.error || !signed.data.session) throw new Error("Test sign-in failed");
    return { client, session: signed.data.session };
  }
  beforeAll(async () => {
    if (!url || !secret) throw new Error("Missing test configuration");
    admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const primary = await admin.from("societies").select("id").eq("code", "s1").single();
    society = primary.data?.["id"] as string;
    if (!society) throw new Error("Missing primary society");
    const board = await admin.from("society_board").select("members").eq("society_id", society).single();
    const members = board.data?.["members"] as { flat_id?: string }[];
    const linked = members.find(m => m.flat_id)?.flat_id;
    if (!linked) throw new Error("A selected elected owner is required for this regression test");
    const flats = await admin.from("flats").select("id,resident_user_id").eq("society_id", society);
    elected = flats.data?.find(f => f["id"] === linked)?.["resident_user_id"] as string;
    const eligible = await admin.rpc("committee_announcement_recipients", { _society_id: society });
    if (eligible.error) throw eligible.error;
    recipients = (eligible.data ?? []).map((r: { user_id: string }) => r.user_id);
    const accepted = await admin.from("user_terms_acceptance").select("user_id");
    const acceptedIds = new Set((accepted.data ?? []).map(row => row["user_id"] as string));
    general = flats.data?.find(f => f["resident_user_id"] && acceptedIds.has(f["resident_user_id"] as string) && !recipients.includes(f["resident_user_id"] as string))?.["resident_user_id"] as string;
    const announcements = await admin.from("announcements").select("id").eq("society_id", society).eq("audience", "committee").eq("published", true).order("created_at", { ascending: false }).limit(1);
    notice = announcements.data?.[0]?.["id"] as string;
    if (!elected || !general || !notice) throw new Error("Missing live regression fixtures");
  });
  test("selected elected owner sees published committee notices through resident RLS", async () => {
    const { client, session } = await login(elected);
    expect((await client.rpc("can_view_committee_announcements")).data).toBe(true);
    const visible = await client.from("announcements").select("id").eq("id", notice);
    expect(visible.error).toBeNull();
    expect(visible.data).toHaveLength(1);
    await mkdir("/tmp/browser/committee-announcements", { recursive: true });
    await writeFile("/tmp/browser/committee-announcements/elected-session.json", JSON.stringify({ session, storageKey: `sb-${new URL(url ?? "").hostname.split(".")[0]}-auth-token` }), { mode: 0o600 });
  });
  test("elected owner is included exactly once in push recipients", () => {
    expect(recipients.filter(id => id === elected)).toHaveLength(1);
  });
  test("unselected owner cannot read or receive committee notices", async () => {
    const { client, session } = await login(general);
    expect((await client.rpc("can_view_committee_announcements")).data).toBe(false);
    expect((await client.from("announcements").select("id").eq("id", notice)).data).toHaveLength(0);
    expect(recipients.includes(general)).toBe(false);
    await writeFile("/tmp/browser/committee-announcements/general-session.json", JSON.stringify({ session, storageKey: `sb-${new URL(url ?? "").hostname.split(".")[0]}-auth-token` }), { mode: 0o600 });
  });
  test("Admin is excluded even if elected", async () => {
    const roles = await admin.from("user_roles").select("user_id").eq("role", "admin");
    expect(roles.data?.length).toBeGreaterThan(0);
    for (const row of roles.data ?? []) {
      expect((await admin.rpc("is_committee_announcement_member", { _user_id: row["user_id"], _society_id: society })).data).toBe(false);
      expect(recipients.includes(row["user_id"] as string)).toBe(false);
    }
  });
  test("elected owner does not gain another society's committee access", async () => {
    const others = await admin.from("societies").select("id").neq("id", society);
    expect(others.data?.length).toBeGreaterThan(0);
    for (const other of others.data ?? []) expect((await admin.rpc("is_committee_announcement_member", { _user_id: elected, _society_id: other["id"] })).data).toBe(false);
  });
  for (const role of ["president", "secretary", "treasurer"]) test(`${role} retains committee notice access`, async () => {
    const users = await admin.from("user_roles").select("user_id").eq("role", role);
    const id = users.data?.find(row => recipients.includes(row["user_id"] as string))?.["user_id"];
    expect(typeof id).toBe("string");
    expect((await admin.rpc("is_committee_announcement_member", { _user_id: id, _society_id: society })).data).toBe(true);
  });
});