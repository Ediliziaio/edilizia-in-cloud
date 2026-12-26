import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {reputazioneAuthorization} from '@/lib/authorization/reputazioneAccess';
export function useReputazioneAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...reputazioneAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
