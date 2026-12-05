import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
/** Leaf SMS capabilities authorize their real operations, never wallet setup,
 * provider activation, automations, WhatsApp or another person's mailbox. */
export function useSmsMarketingAccess() {
  const { user } = useAuth();
  const p = usePermissions();
  const company = useEffectiveCompanyId();
  const { decide, loading: pending } = useActionPermissions();
  const native = p.canViewSmsMarketing;
  const source = {
    ownerUserId: user?.id,
    domainAllowed: true,
    legacyScopeAllowed: true,
  };
  const prepareDecision = decide("can_view_sms_marketing.1", native, source);
  const manualSendDecision = decide("can_view_sms_marketing.2", true, source);
  const manualResultsDecision = decide(
    "can_view_sms_marketing.3",
    true,
    source,
  );
  const sendDecision = decide("can_view_sms_marketing.2", native, source);
  const resultsDecision = decide("can_view_sms_marketing.3", native, source);
  const readOnlySource = p.solaLettura &&
    [prepareDecision, sendDecision].some((d) => d.reason === "read-only");
  const loading = p.isLoading || pending === true;
  const verified = !loading && !p.actionPolicyInvalid && !!user?.id;
  const prepare = verified && prepareDecision.allowed;
  const send = verified && sendDecision.allowed;
  const results = verified && resultsDecision.allowed;
  const positiveResults = !p.isAdmin &&
    p.actionPolicy?.actions["can_view_sms_marketing.3"]?.decision === "allow";
  const readSources = verified &&
    (native || prepare || send || results || readOnlySource);
  const key = JSON.stringify([
    user?.id,
    company,
    p.isAdmin,
    p.solaLettura,
    p.actionPermissionsRevision,
    p.actionPolicyInvalid,
    [1, 2, 3].map((n) =>
      p.actionPolicy?.actions[`can_view_sms_marketing.${n}`]
    ),
  ]);
  return {
    prepare,
    send,
    manualSend: verified && manualSendDecision.allowed,
    manualResults: verified && manualResultsDecision.allowed,
    results,
    positiveResults,
    readSources,
    native: verified && native,
    loading,
    key,
    company,
  };
}
