import { describe, expect, it } from "vitest";
import { belongsToSociety, extractRole } from "./society-scope";

describe("society-scope helpers", () => {
  it("extracts highest-privilege role from role or roles array", () => {
    expect(extractRole({ role: "president" })).toBe("president");
    expect(extractRole({ roles: ["resident", "treasurer"] })).toBe("treasurer");
    expect(extractRole({ role: "resident", roles: ["secretary"] })).toBe("secretary");
    expect(extractRole(null)).toBe("resident");
  });

  it("isolates societies while keeping legacy missing society_id on s1", () => {
    expect(belongsToSociety(undefined, "s1")).toBe(true);
    expect(belongsToSociety(null, "s1")).toBe(true);
    expect(belongsToSociety("s1", "s1")).toBe(true);
    expect(belongsToSociety("s2", "s1")).toBe(false);
    expect(belongsToSociety(undefined, "s2")).toBe(false);
    expect(belongsToSociety("s2", "s2")).toBe(true);
    expect(belongsToSociety("s2", null)).toBe(true);
  });
});
