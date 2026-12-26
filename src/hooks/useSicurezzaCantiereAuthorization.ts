import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {sicurezzaCantiereAuthorization} from '@/lib/authorization/sicurezzaCantiereAccess';
export function useSicurezzaCantiereAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...sicurezzaCantiereAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
