import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {subappaltatoriAuthorization} from '@/lib/authorization/subappaltatoriAccess';
export function useSubappaltatoriAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...subappaltatoriAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
