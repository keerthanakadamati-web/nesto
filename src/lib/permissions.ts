export type Role = "admin" | "president" | "secretary" | "treasurer" | "resident" | null;
export const committeeRoles = ["admin", "president", "secretary", "treasurer"] as const;
export function isCommittee(role: Role) { return role !== null && role !== "resident"; }
export function canWriteLive(role: Role) { return role === "admin" || role === "president"; }
export function canSubmitChanges(role: Role) { return canWriteLive(role) || role === "secretary"; }
export function primaryRole(roles: { role: string }[]): Role {
  for (const role of [...committeeRoles, "resident"] as const) {
    if (roles.some((r) => r.role === role)) return role;
  }
  return "resident";
}