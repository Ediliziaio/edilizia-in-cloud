import { useAuth } from "@/contexts/AuthContext";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { usePermissions } from "@/hooks/usePermissions";
import { workReportAuthorization } from "@/lib/authorization/workReportAccess";

export function useWorkReportAuthorization() {
  const {user,role}=useAuth();
  const permissions=usePermissions();
  const {decide,loading}=useActionPermissions();
  return {revision:permissions.actionPermissionsRevision ?? 0,...workReportAuthorization(permissions,user?.id,role,decide,loading),loading:permissions.isLoading||loading};
}
