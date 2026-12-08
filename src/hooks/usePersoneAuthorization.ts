import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {personeAuthorization} from '@/lib/authorization/personeAccess';
export function usePersoneAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...personeAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
