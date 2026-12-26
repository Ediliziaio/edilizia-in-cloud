import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
/** WhatsApp capabilities never authorize another CRM/document source, Meta
 * administration, provider secrets, or another person's private conversation. */
export function useWhatsAppAccess() {
  const { user } = useAuth();
  const p = usePermissions();
  const company = useEffectiveCompanyId();
  const { decide, loading: pending } = useActionPermissions();
  const source = {
    ownerUserId: user?.id,
    domainAllowed: true,
    legacyScopeAllowed: true,
  };
  const readDecision = decide(
    "can_view_marketing_whatsapp.1",
    p.canViewMarketingWhatsapp || p.canViewCompanyWhatsappInbox,
    source,
  );
  const sendDecision = decide(
    "can_view_marketing_whatsapp.2",
    p.canSendCompanyWhatsapp,
    source,
  );
  const queueDecision = decide(
    "can_view_marketing_whatsapp.3",
    p.canManageCompanyWhatsappQueue,
    source,
  );
  const configDecision = decide(
    "can_view_marketing_whatsapp.4",
    p.canEditSettingsIntegrations || p.isAdmin,
    source,
  );
  const loading = p.isLoading || pending === true;
  const verified = !loading && !p.actionPolicyInvalid && !!user?.id;
  const sourceGrant = (n: number, d: { reason: string; allowed: boolean }) =>
    p.actionPolicy?.actions[`can_view_marketing_whatsapp.${n}`]?.decision ===
      "allow" && (d.allowed || d.reason === "read-only");
  const key = JSON.stringify([
    user?.id,
    company,
    p.isAdmin,
    p.solaLettura,
    p.actionPolicyInvalid,
    p.actionPermissionsRevision,
    [1, 2, 3, 4].map((n) =>
      p.actionPolicy?.actions[`can_view_marketing_whatsapp.${n}`]
    ),
  ]);
  return {
    company,
    key,
    loading,
    native: verified && p.canViewMarketingWhatsapp,
    read: verified && readDecision.allowed,
    send: verified && sendDecision.allowed,
    queue: verified && queueDecision.allowed,
    configure: verified && configDecision.allowed,
    overlayRead: verified &&
      decide("can_view_marketing_whatsapp.1", true, source).allowed,
    overlaySend: verified &&
      decide("can_view_marketing_whatsapp.2", true, source).allowed,
    sendRead: verified &&
      (sendDecision.allowed || sourceGrant(2, sendDecision)),
    queueRead: verified &&
      (p.canManageCompanyWhatsappQueue || sourceGrant(3, queueDecision)),
    configRead: verified &&
      (p.canViewSettingsIntegrations || p.canEditSettingsIntegrations ||
        sourceGrant(4, configDecision)),
    positiveRead: !p.isAdmin &&
      p.actionPolicy?.actions["can_view_marketing_whatsapp.1"]?.decision ===
        "allow",
    sourceRead: verified &&
      (p.canViewMarketingWhatsapp || readDecision.allowed ||
        sourceGrant(2, sendDecision) || sourceGrant(3, queueDecision) ||
        sourceGrant(4, configDecision)),
    hasOverrides: !!p.actionPolicy &&
      [1, 2, 3, 4].some((n) =>
        p.actionPolicy?.actions[`can_view_marketing_whatsapp.${n}`]
            ?.decision !==
          undefined &&
        p.actionPolicy?.actions[`can_view_marketing_whatsapp.${n}`]
            ?.decision !==
          "inherit"
      ),
  };
}
