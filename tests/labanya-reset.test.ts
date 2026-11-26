import { describe, expect, test } from "bun:test";
import { createClient } from "@supabase/supabase-js";

const url = process.env["SUPABASE_URL"];
const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
const run = process.env["RUN_LABANYA_RESET_CHECK"] === "true";

// Explicitly opt in: these assertions describe the handover reset, not later client data.
describe.skipIf(!run || !url || !secret)("Labanya manual-test reset", () => {
  const admin = createClient(url ?? "http://localhost", secret ?? "disabled", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const society = "119f9fa5-368b-4bee-b876-902acfa2cf6f";
  const president = "1a8b7804-898d-4202-a375-13c2e56267c6";

  test("Labanya has no flat details or registrations", async () => {
    for (const table of ["flats", "flat_registrations"]) {
      const result = await admin.from(table).select("id").eq("society_id", society);
      expect(result.error).toBeNull();
      expect(result.data).toHaveLength(0);
    }
  });
  test("all eleven saved monthly, quarterly and annual reports remain", async () => {
    const result = await admin.from("financial_reports").select("id,period_type,snapshot").eq("society_id", society);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(11);
    expect(new Set(result.data?.map(r => r["period_type"]))).toEqual(new Set(["monthly", "quarterly", "yearly"]));
    for (const row of result.data ?? []) expect(row["snapshot"]).toBeTruthy();
  });
  test("the requested President login and role remain", async () => {
    const user = await admin.auth.admin.getUserById(president);
    expect(user.error).toBeNull();
    expect(user.data.user?.email).toBe("keerthanakadamati@gmail.com");
    const roles = await admin.from("user_roles").select("role").eq("user_id", president);
    expect(roles.error).toBeNull();
    expect(roles.data?.map(r => r["role"])).toContain("president");
  });
  test("other societies keep all eleven existing committee assignments", async () => {
    const result = await admin.from("society_committee").select("id,user_id").neq("society_id", society);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(11);
    for (const row of result.data ?? []) {
      const user = await admin.auth.admin.getUserById(row["user_id"]);
      expect(user.error).toBeNull();
      expect(user.data.user?.id).toBe(row["user_id"]);
    }
  });
});