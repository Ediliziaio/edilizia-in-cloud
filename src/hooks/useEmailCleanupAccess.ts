import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
export function useEmailCleanupAccess() {
  const { user } = useAuth(),
    p = usePermissions(),
    company = useEffectiveCompanyId();
  const list = useNativeEmailAction("email_operativa.1"),
    read = useNativeEmailAction("email_operativa.2");
  const archive = useNativeEmailAction("email_operativa.8"),
    flags = useNativeEmailAction("email_operativa.7");
  const allowed = list && read && !p.isLoading && !p.actionPolicyInvalid &&
    !!user?.id;
  const positive = !p.isAdmin &&
    (p.actionPolicy?.actions["email_operativa.8"]?.decision === "allow" ||
      p.actionPolicy?.actions["email_operativa.11"]?.decision === "allow");
  const key = JSON.stringify([
    user?.id,
    company,
    allowed,
    p.actionPolicyInvalid,
    p.actionPermissionsRevision,
    p.isAdmin,
    ...[
      "email_operativa.1",
      "email_operativa.2",
      "email_operativa.7",
      "email_operativa.8",
      "email_operativa.11",
    ].map((id) => p.actionPolicy?.actions[id]),
  ]);
  return {
    allowed,
    canAct: archive && flags,
    positive,
    company,
    actor: user?.id,
    key,
  };
}
