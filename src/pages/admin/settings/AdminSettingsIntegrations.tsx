import AdminSettingsIntegrations from "@/components/admin/settings/AdminSettingsIntegrations";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";

export default function AdminSettingsIntegrationsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Integrazioni</h1>
        <p className="text-sm text-muted-foreground max-sm:hidden">I servizi collegati alla piattaforma: stato, problemi e gestione</p>
      </div>
      <PlatformCompanyProvider>
        <AdminSettingsIntegrations />
      </PlatformCompanyProvider>
    </div>
  );
}
