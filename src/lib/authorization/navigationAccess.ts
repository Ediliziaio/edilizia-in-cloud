import type { Permissions } from "@/hooks/usePermissions";
import { canEnterOrderList } from "./orderAccess";
import { canEnterLedger } from "./ledgerAccess";
import {
  canEnterEmail,
  canEnterEmailConfirmations,
  canEnterEmailRules,
  canEnterEmailCleanup,
  canEnterMarketingEmail,
  marketingEmailLanding,
} from "./emailAccess";

const pathname = (url: string) => url.split(/[?#]/)[0].replace(/\/$/, "");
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
    case "/azienda/email":
      return emailHomeUrl(p) !== undefined;
    case "/azienda/marketing/email":
      return canEnterMarketingEmail(p);
    default:
      return undefined;
  }
}
export function actionDestinationUrl(url: string, p: Permissions): string {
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
