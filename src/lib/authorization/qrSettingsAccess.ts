import type { Permissions } from "@/hooks/usePermissions";

export const QR_SETTINGS_ACTIONS = [
  "can_view_settings_orders.7",
  ...Array.from({ length: 5 }, (_, i) => `trasversale.11.${i + 1}`),
];
export function canEnterQrSettings(p: Permissions): boolean {
  if (p.actionPolicyInvalid) return false;
  return (
    p.isAdmin ||
    p.canViewSettingsOrders ||
    p.canEditSettingsOrders ||
    QR_SETTINGS_ACTIONS.some(
      (id) => p.actionPolicy?.actions[id]?.decision === "allow",
    )
  );
}
