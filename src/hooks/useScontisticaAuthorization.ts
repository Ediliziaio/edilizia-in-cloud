import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {scontisticaAuthorization} from '@/lib/authorization/scontisticaAccess';
export function useScontisticaAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...scontisticaAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
