import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {condizioniAuthorization} from '@/lib/authorization/condizioniAccess';
export function useCondizioniAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...condizioniAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
