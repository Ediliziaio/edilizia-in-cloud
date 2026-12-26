import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
export function useEmailRulesAccess() {
  const { user } = useAuth(),
    p = usePermissions(),
    company = useEffectiveCompanyId();
  const allowed = useNativeEmailAction("email_operativa.11") && !p.isLoading &&
    !p.actionPolicyInvalid && !!user?.id;
  const positive = !p.isAdmin &&
    p.actionPolicy?.actions["email_operativa.11"]?.decision === "allow";
  const key = JSON.stringify([
    user?.id,
    company,
    allowed,
    p.actionPermissionsRevision,
    p.actionPolicyInvalid,
    p.actionPolicy?.actions["email_operativa.1"],
    p.actionPolicy?.actions["email_operativa.2"],
    p.actionPolicy?.actions["email_operativa.11"],
    p.isAdmin,
  ]);
  return {
    allowed,
    positive,
    company,
    key,
    nativeExtras: p.canViewMarketingEmail,
  };
}
