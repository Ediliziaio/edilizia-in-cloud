import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const ORDER_ACTIONS = {
  read: "can_view_orders.1",
  create: "can_view_orders.2",
  edit: "can_view_orders.3",
  archive: "can_view_orders.4",
  customer: "can_view_orders.5",
  assign: "can_view_orders.6",
  trash: "can_delete_orders.1",
} as const;

/** Navigation opens the workspace only. The mounted action hook verifies
 * positive authority with the server; neither helper grants data access. */
function canEnterOrderWritePage(p: Permissions, action: string): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canEditOrders;
  const rule = p.actionPolicy?.actions[action];
  if (rule?.decision === "deny") return false;
  if (rule?.decision === "allow") return !p.solaLettura;
  return p.canEditOrders;
}
export const canEnterOrderCreation = (p: Permissions) =>
  canEnterOrderWritePage(p, ORDER_ACTIONS.create);
export const canEnterOrderEditing = (p: Permissions) =>
  canEnterOrderWritePage(p, ORDER_ACTIONS.edit);
export function canEnterOrderConsultation(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewOrders;
  const rule = p.actionPolicy?.actions[ORDER_ACTIONS.read];
  if (rule?.decision === "deny") return false;
  return rule?.decision === "allow" || p.canViewOrders;
}
export const canEnterOrderList = (p: Permissions) =>
  canEnterOrderConsultation(p) ||
  p.canManagePurchasing ||
  (p.actionPolicy?.actions[ORDER_ACTIONS.create]?.decision === "allow" &&
    canEnterOrderCreation(p));

type Decision = (id: string, legacyAllowed: boolean) => AuthorizationResult;

/** Use the capabilities of the effective company. An account's role in a
 * different company is never an additional grant here. Specific header
 * operations inherit the effective edit decision, matching the server. */
export function orderAuthorization(
  p: Pick<
    Permissions,
    | "canViewOrders"
    | "canEditOrders"
    | "canDeleteOrders"
    | "solaLettura"
    | "isLoading"
    | "actionPolicyInvalid"
    | "actionPolicy"
  >,
  decide: Decision,
  verificationPending = false,
) {
  const allowed = (id: string, legacy: boolean, write = false) =>
    !p.isLoading &&
    !p.actionPolicyInvalid &&
    !(
      verificationPending && p.actionPolicy?.actions[id]?.decision === "allow"
    ) &&
    (!write || !p.solaLettura) &&
    decide(id, legacy).allowed;
  const edit = allowed(ORDER_ACTIONS.edit, p.canEditOrders, true);
  return {
    read: allowed(ORDER_ACTIONS.read, p.canViewOrders),
    create: allowed(ORDER_ACTIONS.create, p.canEditOrders, true),
    edit,
    archive: allowed(ORDER_ACTIONS.archive, p.canEditOrders, true),
    customer: allowed(ORDER_ACTIONS.customer, edit, true),
    assign: allowed(ORDER_ACTIONS.assign, edit, true),
    trash: allowed(ORDER_ACTIONS.trash, p.canDeleteOrders, true),
  };
}
