import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {listinoAuthorization} from '@/lib/authorization/listinoAccess';
export function useListinoAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...listinoAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
