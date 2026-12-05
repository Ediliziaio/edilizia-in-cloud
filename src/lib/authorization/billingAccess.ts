import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";
export const BILLING_ACTIONS = {
 read: "can_view_billing.1", create: "can_view_billing.2", edit: "can_view_billing.3", emit: "can_view_billing.4",
 send: "can_view_billing.5", recover: "can_view_billing.6", credit: "can_view_billing.7", remove: "can_view_billing.8", export: "can_view_billing.9",
} as const;
/** Navigation only; data access still requires the verified server snapshot. */
export function canEnterBilling(p: Pick<Permissions,"canViewBilling"|"isAdmin"|"actionPolicyInvalid"|"actionPolicy">) {
 if(p.actionPolicyInvalid)return false;
 if(p.isAdmin)return p.canViewBilling;
 const rule=p.actionPolicy?.actions[BILLING_ACTIONS.read];
 return rule?.decision==="deny"?false:rule?.decision==="allow"||p.canViewBilling;
}
export function billingAuthorization(p: Pick<Permissions,"canViewBilling"|"solaLettura"|"isLoading"|"actionPolicyInvalid"|"actionPolicy">,
 decide: (id: string, legacyAllowed: boolean) => AuthorizationResult, verificationPending = false, sourceReadable = p.canViewBilling) {
 const allowed = (id: string, legacy: boolean, write = false) => !p.isLoading && !p.actionPolicyInvalid
  && !(verificationPending && p.actionPolicy?.actions[id]?.decision === "allow")
  && (!write || !p.solaLettura) && decide(id,legacy).allowed;
 const read = allowed(BILLING_ACTIONS.read,p.canViewBilling);
 return { read, create: read && allowed(BILLING_ACTIONS.create,p.canViewBilling,true),
  edit: read && allowed(BILLING_ACTIONS.edit,p.canViewBilling,true),emit: read && allowed(BILLING_ACTIONS.emit,p.canViewBilling,true),
  send: read && allowed(BILLING_ACTIONS.send,p.canViewBilling,true),recover: read && allowed(BILLING_ACTIONS.recover,p.canViewBilling,true),
  credit: read && allowed(BILLING_ACTIONS.credit,p.canViewBilling,true),remove: read && allowed(BILLING_ACTIONS.remove,p.canViewBilling,true),
  export: allowed(BILLING_ACTIONS.export,sourceReadable) };
}
