import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";
import type { OrderStatus } from "@/lib/orderUtils";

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
  if (action !== ORDER_ACTIONS.create && p.actionPolicy?.actions[ORDER_ACTIONS.read]?.decision === "deny") return false;
  const rule = p.actionPolicy?.actions[action];
  if (rule?.decision === "deny") return false;
  if (rule?.decision === "allow")
    return !p.solaLettura &&
      (action === ORDER_ACTIONS.create || canEnterOrderConsultation(p));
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
  const read = allowed(ORDER_ACTIONS.read, p.canViewOrders);
  const writeAllowed = (id: string, legacy: boolean) =>
    allowed(id, legacy, true) &&
    (p.actionPolicy?.actions[ORDER_ACTIONS.read]?.decision !== "deny" || read) &&
    (p.actionPolicy?.actions[id]?.decision !== "allow" || read);
  const edit = writeAllowed(ORDER_ACTIONS.edit, p.canEditOrders);
  return {
    read,
    create: allowed(ORDER_ACTIONS.create, p.canEditOrders, true),
    edit,
    archive: writeAllowed(ORDER_ACTIONS.archive, edit),
    customer: writeAllowed(ORDER_ACTIONS.customer, edit),
    assign: writeAllowed(ORDER_ACTIONS.assign, edit),
    trash: writeAllowed(ORDER_ACTIONS.trash, p.canDeleteOrders),
  };
}

/** Use the same configured final position as the server. Assistance phases
 * remain outside completion; tied final positions require the same authority. */
export function orderStatusAction(
  statuses: Pick<OrderStatus, "id" | "position" | "is_support_phase">[],
  current: {
    current_status_id?: string | null;
    status?: string | null;
    fulfillment_status?: string | null;
  },
  target: string,
): "edit" | "archive" {
  const normal = statuses.filter((s) => !s.is_support_phase);
  const last = normal.length
    ? Math.max(...normal.map((s) => s.position ?? 0))
    : null;
  const before = statuses.find((s) => s.id === current.current_status_id);
  const after = statuses.find((s) => s.id === target);
  const closedBefore = before
    ? !before.is_support_phase && (before.position ?? 0) === last
    : !["annullato", "cancelled", "canceled"].includes(current.status ?? "") &&
      (current.fulfillment_status === "completed" ||
        current.status === "completato");
  const closedAfter = after
    ? !after.is_support_phase && (after.position ?? 0) === last
    : false;
  return closedBefore || closedAfter ? "archive" : "edit";
}
