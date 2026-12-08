import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {articoliMagazzinoAuthorization} from '@/lib/authorization/articoliMagazzinoAccess';
export function useArticoliMagazzinoAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...articoliMagazzinoAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
