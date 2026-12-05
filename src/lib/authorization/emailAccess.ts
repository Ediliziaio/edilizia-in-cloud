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
