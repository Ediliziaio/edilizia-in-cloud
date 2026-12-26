import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {approvaScontiAuthorization} from '@/lib/authorization/approvaScontiAccess';
export function useApprovaScontiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...approvaScontiAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
