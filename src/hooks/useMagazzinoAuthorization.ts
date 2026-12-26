import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {magazzinoAuthorization} from '@/lib/authorization/magazzinoAccess';
export function useMagazzinoAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...magazzinoAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
