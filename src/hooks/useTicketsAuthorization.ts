import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {ticketsAuthorization} from '@/lib/authorization/ticketsAccess';
export function useTicketsAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...ticketsAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
