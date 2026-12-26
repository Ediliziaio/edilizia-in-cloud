import {usePermissions} from "@/hooks/usePermissions";
import {useActionPermissions} from "@/contexts/ActionPermissionsContext";
import {PAYMENT_ACTIONS,paymentsAuthorization} from "@/lib/authorization/paymentsAccess";
export function usePaymentsAuthorization(){
 const p=usePermissions();const {decide,loading}=useActionPermissions();
 return {...paymentsAuthorization(p,decide,loading),scoped:!!p.actionPolicyInvalid||Object.values(PAYMENT_ACTIONS).some(id=>{const rule=p.actionPolicy?.actions[id];return rule&&rule.decision!=="inherit";})};
}
