import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import {
  ledgerAuthorization,
  LEDGER_ACTIONS,
} from "@/lib/authorization/ledgerAccess";

export function useLedgerAuthorization() {
  const permissions = usePermissions();
  const { decide, loading } = useActionPermissions();
  return {
    ...ledgerAuthorization(permissions, decide, loading),
    scoped:
      !!permissions.actionPolicyInvalid ||
      Object.values(LEDGER_ACTIONS).some((id) => {
        const rule = permissions.actionPolicy?.actions[id];
        return rule && rule.decision !== "inherit";
      }),
  };
}
