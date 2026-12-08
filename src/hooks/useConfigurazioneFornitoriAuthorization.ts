import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {configurazioneFornitoriAuthorization} from '@/lib/authorization/configurazioneFornitoriAccess';
export function useConfigurazioneFornitoriAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...configurazioneFornitoriAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
