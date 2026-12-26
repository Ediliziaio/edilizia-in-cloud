import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const EMAIL_ACTIONS = {
  read: "email_operativa.1",
  messages: "email_operativa.2",
  search: "email_operativa.3",
  draft: "email_operativa.4",
  send: "email_operativa.5",
  reply: "email_operativa.6",
  file: "email_operativa.7",
  archive: "email_operativa.8",
  sync: "email_operativa.9",
  confirmDocument: "email_operativa.10",
  rules: "email_operativa.11",
} as const;
export type EmailActions = Record<keyof typeof EMAIL_ACTIONS, boolean>;
export function canEnterEmail(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  const rule = p.actionPolicy?.actions[EMAIL_ACTIONS.read];
  if (rule?.decision === "deny") return false;
  return rule?.decision === "allow" || p.canViewMarketingEmail;
}
/** A specific sender/DNS grant can reach its own bounded settings command.
 * Existing read access stays available when only its write action is denied. */
function canEnterEmailSetting(
  p: Permissions,
  action: "email_caselle.4" | "email_caselle.5",
): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  return (
    p.canViewMarketingEmail ||
    p.actionPolicy?.actions[action]?.decision === "allow"
  );
}
export const canEnterEmailPreferences = (p: Permissions): boolean =>
  canEnterEmailSetting(p, "email_caselle.4");
export const canEnterEmailDomain = (p: Permissions): boolean =>
  canEnterEmailSetting(p, "email_caselle.5");
export function canEnterEmailDelivery(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  const rule = p.actionPolicy?.actions["email_caselle.6"];
  return (
    rule?.decision !== "deny" &&
    (p.canViewMarketingEmail || rule?.decision === "allow")
  );
}
/** La voce nel menu compare solo a chi ha ricevuto proprio questa azione: per gli altri il menu resta com'era. */
export const showEmailDelivery = (p: Permissions): boolean =>
  canEnterEmailDelivery(p) && p.actionPolicy?.actions["email_caselle.6"]?.decision === "allow";
export function canEnterEmailConfirmations(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  const rule = p.actionPolicy?.actions[EMAIL_ACTIONS.confirmDocument];
  // Confirming a proposal is a write action; denying it does not revoke the
  // existing mailbox reader. A new standalone entry still needs its grant.
  return p.canViewMarketingEmail || rule?.decision === "allow";
}
export function canEnterEmailRules(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  const rule = p.actionPolicy?.actions[EMAIL_ACTIONS.rules];
  return (
    rule?.decision !== "deny" &&
    (p.canViewMarketingEmail || rule?.decision === "allow")
  );
}
export function canEnterEmailCleanup(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  if (p.isAdmin) return p.canViewMarketingEmail;
  return (
    p.canViewMarketingEmail ||
    p.actionPolicy?.actions[EMAIL_ACTIONS.archive]?.decision === "allow" ||
    p.actionPolicy?.actions[EMAIL_ACTIONS.rules]?.decision === "allow"
  );
}
export function marketingEmailLanding(
  p: Permissions,
): "campagne" | "statistiche" | undefined {
  if (p.actionPolicyInvalid) return undefined;
  if (p.isAdmin) return p.canViewMarketingEmail ? "campagne" : undefined;
  const rules = p.actionPolicy?.actions;
  const rule = (n: number) =>
    rules?.[`can_view_marketing_email.${n}`]?.decision;
  if (
    rule(1) !== "deny" &&
    (p.canViewMarketingEmail || [1, 2, 3].some((n) => rule(n) === "allow"))
  )
    return "campagne";
  if (rule(4) !== "deny" && (p.canViewMarketingEmail || rule(4) === "allow"))
    return "statistiche";
  return undefined;
}
export const canEnterMarketingEmail = (p: Permissions): boolean =>
  marketingEmailLanding(p) !== undefined;
/** Personal mail is not disabled by the company's financial read-only switch.
 * Document confirmation has its existing read-only restriction. */
export function emailAuthorization(
  p: Pick<
    Permissions,
    | "canViewMarketingEmail"
    | "solaLettura"
    | "isLoading"
    | "actionPolicyInvalid"
    | "actionPolicy"
  >,
  decide: (id: string, legacy: boolean) => AuthorizationResult,
  pending = false,
): EmailActions {
  return Object.fromEntries(
    Object.entries(EMAIL_ACTIONS).map(([name, id]) => [
      name,
      !p.isLoading &&
        !p.actionPolicyInvalid &&
        !(pending && p.actionPolicy?.actions[id]?.decision === "allow") &&
        (name !== "confirmDocument" || !p.solaLettura) &&
        decide(id, p.canViewMarketingEmail).allowed,
    ]),
  ) as EmailActions;
}
