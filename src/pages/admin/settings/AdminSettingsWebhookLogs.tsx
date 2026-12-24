import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { WebhookAlertsPanel } from "@/components/admin/settings/WebhookAlertsPanel";

export default function AdminSettingsWebhookLogs() {
  const { permissions } = useSuperAdminPermissions();
  if (!permissions.can_manage_admins) return <AccessDenied />;

  return <WebhookAlertsPanel />;
}
