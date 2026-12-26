import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {finanziamentiAuthorization} from '@/lib/authorization/finanziamentiAccess';
export function useFinanziamentiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...finanziamentiAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
