import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { QR_SETTINGS_ACTIONS } from "@/lib/authorization/qrSettingsAccess";

export function useQrSettingsAuthorization(legacyAdministrator = false) {
  const p = usePermissions();
  const { decide, loading: verificationPending } = useActionPermissions();
  const nativeRead =
    p.isAdmin ||
    legacyAdministrator ||
    p.canViewSettingsOrders ||
    p.canEditSettingsOrders;
  const nativeWrite =
    !p.solaLettura &&
    (p.isAdmin || legacyAdministrator || p.canEditSettingsOrders);
  const allowed = (id: string, legacy: boolean, write = false) =>
    !p.isLoading &&
    !p.actionPolicyInvalid &&
    !(
      verificationPending && p.actionPolicy?.actions[id]?.decision === "allow"
    ) &&
    (!write || !p.solaLettura) &&
    decide(id, legacy).allowed;
  const management = allowed("can_view_settings_orders.7", nativeWrite, true);
  const read = allowed("trasversale.11.1", nativeRead || management);
  const create = allowed("trasversale.11.2", management, true);
  const edit = allowed("trasversale.11.3", management, true);
  const archive = allowed("trasversale.11.4", management, true);
  const download = allowed("trasversale.11.5", nativeRead || management);
  return {
    loading:
      p.isLoading ||
      (!!verificationPending &&
        QR_SETTINGS_ACTIONS.some(
          (id) => p.actionPolicy?.actions[id]?.decision === "allow",
        )),
    revision: p.actionPermissionsRevision ?? 0,
    scoped:
      !!p.actionPolicyInvalid ||
      QR_SETTINGS_ACTIONS.some(
        (id) =>
          p.actionPolicy?.actions[id] &&
          p.actionPolicy.actions[id].decision !== "inherit",
      ),
    read,
    create,
    edit,
    archive,
    download,
    canEnter: read || create || edit || archive || download,
    nativeSettings: nativeRead,
  };
}
