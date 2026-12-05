import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const LEDGER_ACTIONS = {
  read: "can_view_prima_nota.1",
  create: "can_view_prima_nota.2",
  edit: "can_view_prima_nota.3",
  reverse: "can_view_prima_nota.4",
  remove: "can_view_prima_nota.5",
} as const;

/** Navigation is not a data grant. A positive decision is verified by the
 * company provider and by the native invoker policies at the point of use. */
export function canEnterLedger(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewPrimaNota;
  const rule = p.actionPolicy?.actions[LEDGER_ACTIONS.read];
  if (rule?.decision === "deny") return false;
  return rule?.decision === "allow" || p.canViewPrimaNota;
}

export function ledgerAuthorization(
  p: Pick<
    Permissions,
    | "canViewPrimaNota"
    | "isAdmin"
    | "solaLettura"
    | "isLoading"
    | "actionPolicyInvalid"
    | "actionPolicy"
  >,
  decide: (id: string, legacyAllowed: boolean) => AuthorizationResult,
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
  const read = allowed(LEDGER_ACTIONS.read, p.canViewPrimaNota);
  return {
    read,
    create: read && allowed(LEDGER_ACTIONS.create, p.canViewPrimaNota, true),
    edit: read && allowed(LEDGER_ACTIONS.edit, p.canViewPrimaNota, true),
    reverse: read && allowed(LEDGER_ACTIONS.reverse, p.isAdmin, true),
    remove: read && allowed(LEDGER_ACTIONS.remove, p.isAdmin, true),
  };
}
