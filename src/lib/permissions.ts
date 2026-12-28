export type Role = "admin" | "president" | "secretary" | "treasurer" | "resident" | null;
export const committeeRoles = ["admin", "president", "secretary", "treasurer"] as const;
export function isCommittee(role: Role) { return role !== null && role !== "resident"; }
export function canWriteLive(role: Role) { return role === "admin" || role === "president"; }
export function canApproveFlatRegistration(role: Role) {
  return role === "admin" || role === "president" || role === "secretary";
}
export function canSubmitChanges(role: Role) { return canWriteLive(role) || role === "secretary"; }
export function canConfirmPayments(role: Role) { return role === "treasurer" || role === "admin"; }
export type PaymentDecisionTarget = {
  recorded_by?: string | null | undefined;
  flat_owner_user_id?: string | null | undefined;
  flat_tenant_user_id?: string | null | undefined;
  requires_president_approval?: boolean | null | undefined;
};

export function isTreasurerOwnedPayment(
  _payment: PaymentDecisionTarget,
  _treasurerUserIds?: ReadonlySet<string> | string[] | null,
): boolean {
  return false;
}

export function canDecidePayment(
  role: Role,
  _payment: PaymentDecisionTarget,
  _currentUserId: string | null | undefined,
  _treasurerUserIds?: ReadonlySet<string> | string[] | null,
): boolean {
  return role === "admin" || role === "treasurer";
}
export function canAddExpenses(role: Role) { return canSubmitChanges(role) || role === "treasurer"; }
export function primaryRole(roles: { role: string }[]): Role {
  for (const role of [...committeeRoles, "resident"] as const) {
    if (roles.some((r) => r.role === role)) return role;
  }
  return "resident";
}
export function roleLabel(role: Role): string {
  if (role === "admin") return "Administrator";
  if (role === "president") return "President";
  if (role === "secretary") return "Secretary";
  if (role === "treasurer") return "Treasurer";
  if (role === "resident") return "Owner";
  return "";
}/** Treasurer approves money collected and Corpus Fund; only President approves expenses. */
export function canDecideModule(role: Role, module: string) {
  if (module === "payments" || module === "fund_years") return role === "treasurer" || role === "admin";
  if (module === "complaints") return role === "president" || role === "secretary";
  return role === "president";
}
