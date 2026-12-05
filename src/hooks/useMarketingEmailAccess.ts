import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
/** Marketing rights never authorize a personal mailbox. Each child command
 * still needs its native campaign/source and server-side tenant checks. */
export function useMarketingEmailAccess() {
  const { user } = useAuth(),
    p = usePermissions(),
    company = useEffectiveCompanyId();
  const { decide, loading: snapshotLoading } = useActionPermissions();
  const native = p.canViewMarketingEmail;
  const source = {
    ownerUserId: user?.id,
    domainAllowed: true,
    legacyScopeAllowed: true,
  };
  const editDecision = decide("can_view_marketing_email.2", native, source);
  const sendDecision = decide("can_view_marketing_email.3", native, source);
  const edit = editDecision.allowed;
  const send = sendDecision.allowed;
  const readOnlyGrant = p.solaLettura &&
    [2, 3].some((n) =>
      p.actionPolicy?.actions[`can_view_marketing_email.${n}`]?.decision ===
        "allow" &&
      (n === 2 ? editDecision : sendDecision).reason === "read-only"
    );
  const list = decide(
    "can_view_marketing_email.1",
    native || edit || send || readOnlyGrant,
    source,
  )
    .allowed;
  const results = decide("can_view_marketing_email.4", native, source).allowed;
  const loading = p.isLoading || snapshotLoading === true;
  const verified = !loading && !p.actionPolicyInvalid && !!user?.id;
  const positiveResults = !p.isAdmin &&
    p.actionPolicy?.actions["can_view_marketing_email.4"]?.decision === "allow";
  const key = JSON.stringify([
    user?.id,
    company,
    p.isAdmin,
    p.solaLettura,
    p.actionPermissionsRevision,
    p.actionPolicyInvalid,
    [1, 2, 3, 4].map((n) =>
      p.actionPolicy?.actions[`can_view_marketing_email.${n}`]
    ),
  ]);
  return {
    loading,
    list: verified && list,
    edit: verified && list && edit,
    send: verified && list && send,
    results: verified && results,
    positiveResults,
    positiveSend: !p.isAdmin &&
      p.actionPolicy?.actions["can_view_marketing_email.3"]?.decision ===
        "allow",
    positiveEdit: edit && !p.isAdmin &&
      p.actionPolicy?.actions["can_view_marketing_email.2"]?.decision ===
        "allow",
    positiveMutation: !p.isAdmin &&
      [2, 3].some((n) =>
        p.actionPolicy?.actions[`can_view_marketing_email.${n}`]?.decision ===
          "allow"
      ),
    key,
    company,
  };
}
