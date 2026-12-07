import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {manutenzioneAuthorization} from '@/lib/authorization/manutenzioneAccess';
export function useManutenzioneAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...manutenzioneAuthorization(permissions,context.decide,context.loading),loading:permissions.isLoading||context.loading};
}
