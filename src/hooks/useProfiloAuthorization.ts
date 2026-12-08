import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {profiloAuthorization} from '@/lib/authorization/profiloAccess';
export function useProfiloAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...profiloAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
