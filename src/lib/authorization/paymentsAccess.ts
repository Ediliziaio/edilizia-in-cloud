import type {Permissions} from "@/hooks/usePermissions";
import type {AuthorizationResult} from "../../../shared/authorization/types";
export const PAYMENT_ACTIONS={receive:"can_manage_payments.1",spend:"can_manage_payments.2",reverseReceipt:"can_manage_payments.3",reverseSpend:"can_manage_payments.4",link:"can_manage_payments.5"} as const;
type PaymentPermissions=Pick<Permissions,"isAdmin"|"isLoading"|"solaLettura"|"canManagePayments"|"canViewBilling"|"canViewScadenzario"|"canViewTesoreria"|"canViewPrimaNota"|"canViewCosts"|"canReconcileBankTransactions"|"actionPolicy"|"actionPolicyInvalid">;
/** Source consultation and native bank/account capabilities remain required. */
export function paymentsAuthorization(p:PaymentPermissions,decide:(id:string,native:boolean)=>AuthorizationResult,loading=false){
 const nativeReceipt=!!(p.isAdmin||p.canManagePayments||p.canViewBilling||p.canViewScadenzario||p.canViewTesoreria);
 const legacy={receive:nativeReceipt,spend:!!(p.isAdmin||p.canViewCosts),reverseReceipt:nativeReceipt,reverseSpend:!!(p.isAdmin||(p.canViewCosts&&(p.canManagePayments||p.canViewPrimaNota))),link:!!(p.isAdmin||p.canManagePayments||p.canReconcileBankTransactions)};
 const result={} as Record<keyof typeof PAYMENT_ACTIONS,boolean>;
 for(const key of Object.keys(PAYMENT_ACTIONS) as Array<keyof typeof PAYMENT_ACTIONS>){const id=PAYMENT_ACTIONS[key];result[key]=!p.isLoading&&!p.solaLettura&&!p.actionPolicyInvalid&&!(loading&&p.actionPolicy?.actions[id]?.decision==="allow")&&decide(id,legacy[key]).allowed;}
 return result;
}
