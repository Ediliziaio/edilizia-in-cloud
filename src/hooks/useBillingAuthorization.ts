import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { billingAuthorization,BILLING_ACTIONS } from "@/lib/authorization/billingAccess";
export function useBillingAuthorization(sourceReadable?: boolean) {
 const permissions=usePermissions();const { decide, loading }=useActionPermissions();
 return {...billingAuthorization(permissions,decide,loading,sourceReadable),pending:permissions.isLoading||loading,scoped:!!permissions.actionPolicyInvalid
  ||Object.values(BILLING_ACTIONS).some(id=>{const rule=permissions.actionPolicy?.actions[id];return rule&&rule.decision!=="inherit";})};
}
