import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useOrderAuthorization } from "@/hooks/useOrderAuthorization";
import { orderMoneyAuthorization } from "@/lib/authorization/orderMoneyAccess";
export function useOrderMoneyAuthorization() {
  const permissions = usePermissions();
  const { decide, loading } = useActionPermissions();
  const order = useOrderAuthorization();
  return orderMoneyAuthorization(permissions, decide, order.read, loading);
}
