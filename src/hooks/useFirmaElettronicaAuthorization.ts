import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {firmaElettronicaAuthorization} from '@/lib/authorization/firmaElettronicaAccess';
export function useFirmaElettronicaAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...firmaElettronicaAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
