import { landingURL as whatsappLanding, canEnterConversations, canEnterLocale } from "./whatsappNavigation";
import type { Permissions } from "@/hooks/usePermissions";
import { canEnterOrderList, canEnterOrderConsultation } from "./orderAccess";
import { canEnterLedger } from "./ledgerAccess";
import { canEnterWorkDiary } from "./workReportAccess";
import { canEnterBilling } from "./billingAccess";
import { canEnterSms, smsLanding } from "./smsAccess";
import {
  canEnterEmail,
  canEnterEmailConfirmations,
  canEnterEmailRules,
  canEnterEmailCleanup,
  canEnterMarketingEmail,
  marketingEmailLanding,
} from "./emailAccess";

const pathname = (url: string) => url.split(/[?#]/)[0].replace(/\/$/, "");
/** Navigation grants access to the page frame only. Its bounded server reader
 * and verified mutation check remain decisive; a background write-check failure
 * must not unmount an already loaded library. */
export function canEnterBomLibrary(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  return (
    p.canViewOrders ||
    (!p.isAdmin &&
      !p.solaLettura &&
      p.actionPolicy?.actions["can_validate_bom.5"]?.decision === "allow")
  );
}
/** A journal-only grant needs a destination without granting the Orders page.
 * Existing users keep the journal inside their usual Reports tab. */
export function standaloneWorkDiary(p: Permissions): boolean {
  return (
    p.actionPolicy?.actions["can_view_giornale_lavori.1"]?.decision ===
      "allow" &&
    canEnterWorkDiary(p) &&
    !canEnterOrderConsultation(p)
  );
}
/** A queried sidebar tab can have a narrower native permission than its hub. */
export function sidebarDestinationAccess(
  url: string,
  p: Permissions,
): boolean | undefined {
  return /[?#]/.test(url) ? undefined : actionDestinationAccess(url, p);
}
/** Navigation only: the destination's existing server checks remain mandatory. */
export function emailHomeUrl(p: Permissions): string | undefined {
  if (canEnterEmail(p)) return "/azienda/email";
  if (canEnterEmailConfirmations(p)) return "/azienda/email/documenti";
  if (canEnterEmailRules(p)) return "/azienda/email/ai";
  if (canEnterEmailCleanup(p)) return "/azienda/email/bonifica";
  return undefined;
}
/** Unknown destinations retain their current coarse permission decision. */
export function actionDestinationAccess(
  url: string,
  p: Permissions,
): boolean | undefined {
  switch (pathname(url)) {
    case "/azienda/ordini":
      return canEnterOrderList(p);
    case "/azienda/prima-nota":
      return canEnterLedger(p);
    case "/azienda/scomposizioni":
      return canEnterBomLibrary(p);
    case "/azienda/giornale-lavori":
      return canEnterWorkDiary(p);
    case "/azienda/whatsapp":
      return whatsappLanding(p) !== undefined;
    case "/azienda/whatsapp/conversazioni":
      return canEnterConversations(p);
    case "/azienda/whatsapp-locale":
      return canEnterLocale(p);
    case "/azienda/sms":
    case "/azienda/sms-marketing":
      return canEnterSms(p);
    case "/azienda/documenti":
      return canEnterBilling(p);
    case "/azienda/email":
      return emailHomeUrl(p) !== undefined;
    case "/azienda/marketing/email":
      return canEnterMarketingEmail(p);
    default:
      return undefined;
  }
}
export function actionDestinationUrl(url: string, p: Permissions): string {
  if (pathname(url) === "/azienda/whatsapp") return whatsappLanding(p) ?? url;
  if (
    ["/azienda/sms", "/azienda/sms-marketing"].includes(pathname(url)) &&
    !p.canViewSmsMarketing
  ) {
    const landing = smsLanding(p);
    if (landing) return `/azienda/sms?tab=${landing}`;
  }
  if (
    pathname(url) === "/azienda/marketing/email" &&
    marketingEmailLanding(p) === "statistiche"
  )
    return "/azienda/marketing/email?tab=statistiche";
  if (pathname(url) !== "/azienda/email") return url;
  const home = emailHomeUrl(p);
  return home && home !== "/azienda/email" ? home : url;
}
export function actionDestinationTitle(
  url: string,
  title: string,
  p: Permissions,
): string {
  if (pathname(url) !== "/azienda/email") return title;
  const home = emailHomeUrl(p);
  if (home === "/azienda/email/documenti") return "Documenti da confermare";
  if (home === "/azienda/email/ai") return "AI della casella email";
  if (home === "/azienda/email/bonifica") return "Bonifica";
  return title;
}
