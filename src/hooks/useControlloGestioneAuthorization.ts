import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { controlloGestioneAuthorization } from "@/lib/authorization/controlloGestioneAccess";

export function useControlloGestioneAuthorization() {
  const permissions = usePermissions();
  const { decide } = useActionPermissions();
  return controlloGestioneAuthorization(permissions, decide);
}
