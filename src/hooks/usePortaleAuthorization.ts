import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {portaleAuthorization} from '@/lib/authorization/portaleAccess';
export function usePortaleAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...portaleAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
