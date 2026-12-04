import type { Permissions } from "@/hooks/usePermissions";

export const HR_SITE_ACTIONS = Array.from(
  { length: 7 },
  (_, index) => `trasversale.2.${index + 1}`,
);

/** A site grant opens only the sites surface, without HR records or accounts. */
export function canEnterHrSites(p: Permissions): boolean {
  if (p.isAdmin || p.canViewPersone) return true;
  if (p.actionPolicyInvalid) return false;
  return HR_SITE_ACTIONS.some(
    (id) => p.actionPolicy?.actions[id]?.decision === "allow",
  );
}
