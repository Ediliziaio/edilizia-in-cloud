import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import {
  ORDER_ACTIONS,
  orderAuthorization,
} from "@/lib/authorization/orderAccess";

export function useOrderAuthorization() {
  const permissions = usePermissions();
  const { decide, loading } = useActionPermissions();
  return {
    ...orderAuthorization(permissions, decide, loading),
    scoped:
      !!permissions.actionPolicyInvalid ||
      Object.values(ORDER_ACTIONS).some((id) => {
        const rule = permissions.actionPolicy?.actions[id];
        return rule && rule.decision !== "inherit";
      }),
  };
}
