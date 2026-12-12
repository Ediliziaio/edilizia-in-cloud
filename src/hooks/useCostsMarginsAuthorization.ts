import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { costsMarginsAuthorization } from "@/lib/authorization/costsMarginsAccess";

export function useCostsMarginsAuthorization() {
  const permissions = usePermissions();
  const { decide } = useActionPermissions();
  return costsMarginsAuthorization(permissions, decide);
}
