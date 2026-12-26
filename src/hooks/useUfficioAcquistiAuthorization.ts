import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {ufficioAcquistiAuthorization} from '@/lib/authorization/ufficioAcquistiAccess';
export function useUfficioAcquistiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...ufficioAcquistiAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
