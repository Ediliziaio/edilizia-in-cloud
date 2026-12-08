import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {esportaClientiAuthorization} from '@/lib/authorization/esportaClientiAccess';
export function useEsportaClientiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...esportaClientiAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
