import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {subappaltatoriMensiliAuthorization} from '@/lib/authorization/subappaltatoriMensiliAccess';
export function useSubappaltatoriMensiliAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...subappaltatoriMensiliAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
