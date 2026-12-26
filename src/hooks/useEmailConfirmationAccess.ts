import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";

/** Cache and command routing use the verified session and current policy.
 * A positive grant reaches bounded APIs; inherited callers keep native APIs. */
export function useEmailConfirmationAccess() {
  const { user } = useAuth();
  const p = usePermissions();
  const company = useEffectiveCompanyId();
  const { decide } = useActionPermissions();
  const confirmation = decide("email_operativa.10", true, {
    ownerUserId: user?.id,
    domainAllowed: true,
    legacyScopeAllowed: true,
  });
  const canList = useNativeEmailAction("email_operativa.1"),
    canRead = useNativeEmailAction("email_operativa.2");
  // Child SELECT was already independent of its confirmation mutation.
  // Native RLS still decides which inherited rows exist for this caller.
  const allowed = canList && canRead && !p.isLoading &&
    !p.actionPolicyInvalid && !!user?.id;
  const positive = !p.isAdmin &&
    p.actionPolicy?.actions["email_operativa.10"]?.decision === "allow";
  const sourceDecision = [
      "explicit-deny",
      "blocked",
      "outside-company",
      "outside-scope",
      "domain-constraint",
    ].includes(confirmation.reason)
    ? confirmation.reason
    : "read";
  const key = JSON.stringify([
    user?.id,
    company,
    allowed,
    // Pausing a write after a temporary snapshot failure does not invalidate
    // an already verified read. An actual source denial still revalidates it.
    sourceDecision,
    p.actionPermissionsRevision,
    p.actionPolicyInvalid,
    p.actionPolicy?.actions["email_operativa.1"],
    p.actionPolicy?.actions["email_operativa.2"],
    p.actionPolicy?.actions["email_operativa.10"],
    p.isAdmin,
  ]);
  return { allowed, canConfirm: confirmation.allowed, positive, company, key };
}
