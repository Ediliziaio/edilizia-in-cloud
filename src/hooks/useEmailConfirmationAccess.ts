import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";

/** Cache and command routing use the verified session and current policy.
 * A positive grant reaches bounded APIs; inherited callers keep native APIs. */
export function useEmailConfirmationAccess() {
  const { user } = useAuth();
  const p = usePermissions();
  const company = useEffectiveCompanyId();
  const allowed = useNativeEmailAction("email_operativa.10") && !p.isLoading &&
    !p.actionPolicyInvalid && !!user?.id;
  const positive = !p.isAdmin &&
    p.actionPolicy?.actions["email_operativa.10"]?.decision === "allow";
  const key = JSON.stringify([
    user?.id,
    company,
    allowed,
    p.actionPermissionsRevision,
    p.actionPolicyInvalid,
    p.actionPolicy?.actions["email_operativa.1"],
    p.actionPolicy?.actions["email_operativa.2"],
    p.actionPolicy?.actions["email_operativa.10"],
    p.solaLettura,
    p.isAdmin,
  ]);
  return { allowed, positive, company, key };
}
