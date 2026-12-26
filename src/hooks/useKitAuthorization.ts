import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {kitAuthorization} from '@/lib/authorization/kitAccess';
export function useKitAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...kitAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
