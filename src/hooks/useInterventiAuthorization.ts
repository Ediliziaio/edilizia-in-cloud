import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {interventiAuthorization} from '@/lib/authorization/interventiAccess';
export function useInterventiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...interventiAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
