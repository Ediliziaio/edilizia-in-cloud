import type { Permissions } from "@/hooks/usePermissions";

export const LOCATION_ACTIONS = [
  "trasversale.1.1",
  "trasversale.1.2",
  "trasversale.1.3",
  "trasversale.1.4",
  "trasversale.1.5",
  "trasversale.1.6",
] as const;

/** Navigation only. Data and commands remain protected by their own server
 * contracts; showing a link never grants People/Users or refreshes Auth. */
export function canEnterLocationSettings(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  const rules = p.actionPolicy?.actions;
  if (LOCATION_ACTIONS.some((id) => rules?.[id]?.decision === "allow"))
    return true;
  if (rules?.[LOCATION_ACTIONS[0]]?.decision === "deny") return false;
  return p.isAdmin || p.canViewSettingsPeople;
}
