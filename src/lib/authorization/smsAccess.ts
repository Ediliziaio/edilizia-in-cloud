import type { Permissions } from "@/hooks/usePermissions";

/** Entry grants never activate the wallet, provider setup or automations. */
export function smsLanding(
  p: Permissions,
): "panoramica" | "invia" | "campagne" | undefined {
  if (p.actionPolicyInvalid) return undefined;
  if (p.canViewSmsMarketing) return "panoramica";
  if (p.isAdmin) return undefined;
  const allowed = (n: number) =>
    p.actionPolicy?.actions[`can_view_sms_marketing.${n}`]?.decision ===
    "allow";
  if (allowed(3)) return "panoramica";
  if (allowed(2)) return "invia";
  if (allowed(1)) return "campagne";
  return undefined;
}
export const canEnterSms = (p: Permissions): boolean =>
  smsLanding(p) !== undefined;
