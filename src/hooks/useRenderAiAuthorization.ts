import {useActionPermissions} from '@/contexts/ActionPermissionsContext';
import {usePermissions} from '@/hooks/usePermissions';
import {renderAiAuthorization} from '@/lib/authorization/renderAiAccess';
export function useRenderAiAuthorization(){
 const permissions=usePermissions(),context=useActionPermissions();
 return{...renderAiAuthorization(permissions,context.loading),loading:permissions.isLoading||context.loading};
}
