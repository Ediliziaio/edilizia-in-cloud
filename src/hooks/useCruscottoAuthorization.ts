import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { cruscottoAuthorization } from "@/lib/authorization/cruscottoAccess";

export function useCruscottoAuthorization() {
  const permissions = usePermissions();
  const { decide } = useActionPermissions();
  return cruscottoAuthorization(permissions, decide);
}
