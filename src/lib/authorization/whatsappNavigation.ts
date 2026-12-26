import type { Permissions } from "@/hooks/usePermissions";
import { parseStoredActionPolicy } from "../../../shared/authorization/policy";

type NavigationPermissions = Pick<
  Permissions,
  | "canViewMarketingWhatsapp"
  | "isAdmin"
  | "actionPolicy"
  | "actionPolicyInvalid"
>;
type Landing =
  | "/azienda/whatsapp"
  | "/azienda/whatsapp/conversazioni"
  | "/azienda/whatsapp-locale?tab=invii"
  | "/azienda/whatsapp-locale?tab=numeri";

/** Stored policy is an entry hint only. The bounded reader and fresh command
 * checks remain authoritative, including read-only and provider/source guards.
 * Navigation does not depend on a queried mutation decision or its refresh. */
function hints(p: NavigationPermissions) {
  if (p.actionPolicyInvalid) return undefined;
  try {
    const policy = parseStoredActionPolicy(p.actionPolicy);
    const granted = (n: number) => {
      if (p.isAdmin) return false;
      const rule = policy.actions[`can_view_marketing_whatsapp.${n}`];
      return rule?.decision === "allow" &&
        (rule.scope === "legacy" || rule.scope === "company");
    };
    return { native: p.canViewMarketingWhatsapp, granted };
  } catch {
    return undefined;
  }
}

/** Minimal Meta/Locale composers and finite conversation reader; no CRM entry. */
export function canEnterConversations(p: NavigationPermissions): boolean {
  const h = hints(p);
  return !!h && (h.native || h.granted(1) || h.granted(2));
}

/** Locale read1, real queue3 and channel configuration4 have existing tabs.
 * Send2 alone uses the finite composer entry, including its Locale editor. */
export function canEnterLocale(p: NavigationPermissions): boolean {
  const h = hints(p);
  return !!h && (h.native || h.granted(1) || h.granted(3) || h.granted(4));
}

/** Preserve the old coarse destination; new grants land on their own source.
 * A read-only mutation grant still needs its independently authorized reader. */
export function landingURL(p: NavigationPermissions): Landing | undefined {
  const h = hints(p);
  if (!h) return undefined;
  if (h.native) return "/azienda/whatsapp";
  if (h.granted(1) || h.granted(2)) {
    return "/azienda/whatsapp/conversazioni";
  }
  if (h.granted(3)) return "/azienda/whatsapp-locale?tab=invii";
  if (h.granted(4)) return "/azienda/whatsapp-locale?tab=numeri";
  return undefined;
}
