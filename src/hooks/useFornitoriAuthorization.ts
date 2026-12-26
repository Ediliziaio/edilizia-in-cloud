import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {fornitoriAuthorization} from '@/lib/authorization/fornitoriAccess';
export function useFornitoriAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...fornitoriAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
