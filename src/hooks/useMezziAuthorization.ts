import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {mezziAuthorization} from '@/lib/authorization/mezziAccess';
export function useMezziAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...mezziAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
