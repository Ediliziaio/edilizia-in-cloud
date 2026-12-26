import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";
export const ORDER_MONEY_ACTIONS = {
  prices: "can_view_order_amounts.1",
  contract: "can_view_order_amounts.2",
  totals: "can_view_order_amounts.3",
} as const;
type Facts = Pick<Permissions, "canViewOrderAmounts" | "isLoading" | "actionPolicyInvalid" | "actionPolicy">;
type Decision = (id: string, legacyAllowed: boolean) => AuthorizationResult;
export const hasOrderMoneyRules = (policy: Permissions["actionPolicy"]) =>
  Object.values(ORDER_MONEY_ACTIONS).some(id => policy?.actions[id] && policy.actions[id].decision !== "inherit");
export function orderMoneyAuthorization(p: Facts, decide: Decision, consultation: boolean, pending = false) {
  const allowed = (id: string) => {
    const rule = p.actionPolicy?.actions[id];
    const needsConsultation = rule?.decision === "allow" || p.actionPolicy?.actions["can_view_orders.1"]?.decision === "deny";
    return !p.isLoading && !p.actionPolicyInvalid && !(pending && rule?.decision === "allow") &&
      (!needsConsultation || consultation) && decide(id, p.canViewOrderAmounts).allowed;
  };
  const prices = allowed(ORDER_MONEY_ACTIONS.prices), contract = allowed(ORDER_MONEY_ACTIONS.contract), totals = allowed(ORDER_MONEY_ACTIONS.totals);
  return { prices, contract, totals, full: prices && contract && totals,
    scoped: hasOrderMoneyRules(p.actionPolicy) };
}
