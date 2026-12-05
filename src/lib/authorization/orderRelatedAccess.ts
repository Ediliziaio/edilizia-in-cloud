import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const ORDER_RELATED_ACTIONS = {
  paymentStatus: "can_view_order_payment_status.1",
  evidence: "can_approve_variations.1",
  approveVariation: "can_approve_variations.2",
} as const;
type Decision = (id: string, legacyAllowed: boolean) => AuthorizationResult;
type Facts = Pick<Permissions, "isLoading" | "actionPolicyInvalid" | "actionPolicy" | "solaLettura">;

/** These capabilities never promote the native order editor or expose prices. */
export function orderRelatedAllowed(
  facts: Facts, decide: Decision, action: string, nativeAllowed: boolean,
  consultation: boolean, pending = false,
) {
  const rule = facts.actionPolicy?.actions[action];
  const needsConsultation = rule?.decision === "allow" ||
    facts.actionPolicy?.actions["can_view_orders.1"]?.decision === "deny";
  return !facts.isLoading && !facts.actionPolicyInvalid &&
    !(rule?.decision === "allow" && pending) &&
    (action === ORDER_RELATED_ACTIONS.paymentStatus || !facts.solaLettura) &&
    (!needsConsultation || consultation) && decide(action, nativeAllowed).allowed;
}
