import { expect, it } from "vitest";
import { mapDbRowToPermissions, type Permissions } from "@/hooks/usePermissions";
import { ORDER_RELATED_ACTIONS as A, orderRelatedAllowed } from "@/lib/authorization/orderRelatedAccess";
import current from "../fixtures/authorization-current-snapshots.json";
import december5 from "../fixtures/authorization-current-snapshots-20261205.json";
import type { AuthorizationResult } from "../../../shared/authorization/types";
const inherited = (_id: string, allowed: boolean): AuthorizationResult => ({ allowed, reason: "legacy" });
const policyDecision = (p: Permissions) => (id: string, native: boolean): AuthorizationResult => ({ allowed: p.actionPolicy?.actions[id]?.decision === "allow" || p.actionPolicy?.actions[id]?.decision !== "deny" && native, reason: "legacy" });
const granted = (id: string, decision: "allow" | "deny") => {
  const p = mapDbRowToPermissions({});
  return { ...p, actionPolicy: { version: 1 as const, actions: { [id]: { decision, scope: "company" as const } } } };
};
it.each([current, december5])("preserves every current status, upload and approval capability against independent expected facts", cohort => {
  for (const sample of cohort.cases) {
    const p = mapDbRowToPermissions(sample.permissions);
    const expected = sample.expected;
    expect(orderRelatedAllowed(p, inherited, A.paymentStatus, p.canViewOrderPaymentStatus, p.canViewOrders)).toBe(expected.canViewOrderPaymentStatus);
    expect(orderRelatedAllowed(p, inherited, A.evidence, p.canEditOrders, p.canViewOrders)).toBe(expected.canEditOrders);
    expect(orderRelatedAllowed(p, inherited, A.approveVariation, p.canEditOrders && p.canApproveVariations, p.canViewOrders)).toBe(expected.canEditOrders && expected.canApproveVariations);
  }
});
it("denies the copy command without removing acceptance or editing", () => {
  const p = granted(A.evidence, "deny");
  expect(orderRelatedAllowed(p, policyDecision(p), A.evidence, true, true)).toBe(false);
  expect(orderRelatedAllowed(p, policyDecision(p), A.approveVariation, true, true)).toBe(true);
});
it.each([A.paymentStatus, A.evidence, A.approveVariation])("requires verified same-order consultation for a new %s grant", action => {
  const p = granted(action, "allow");
  expect(orderRelatedAllowed(p, policyDecision(p), action, false, false)).toBe(false);
  expect(orderRelatedAllowed(p, policyDecision(p), action, false, true, true)).toBe(false);
  expect(orderRelatedAllowed(p, policyDecision(p), action, false, true)).toBe(true);
});
it("leaves status visible in read-only mode while blocking mutations", () => {
  for (const action of Object.values(A)) {
    const p = { ...granted(action, "allow"), solaLettura: true };
    expect(orderRelatedAllowed(p, policyDecision(p), action, true, true)).toBe(action === A.paymentStatus);
  }
});
