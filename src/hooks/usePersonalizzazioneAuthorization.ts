import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {personalizzazioneAuthorization} from '@/lib/authorization/personalizzazioneAccess';
export function usePersonalizzazioneAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...personalizzazioneAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
