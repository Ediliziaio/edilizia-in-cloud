import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {sicurezzaAuthorization} from '@/lib/authorization/sicurezzaAccess';
export function useSicurezzaAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...sicurezzaAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
