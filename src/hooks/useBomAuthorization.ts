import {useAuth} from '@/contexts/AuthContext';
import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {bomAuthorization} from '@/lib/authorization/bomAccess';
export function useBomAuthorization(){
 const{user}=useAuth(),permissions=usePermissions(),context=useActionPermissions();
 return{...bomAuthorization(permissions,user?.id,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
