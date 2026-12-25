import { Plug } from "lucide-react";
import AdminSettingsIntegrations from "@/components/admin/settings/AdminSettingsIntegrations";
import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";

export default function AdminSettingsIntegrationsPage() {
  return (
    <PlatformCompanyProvider>
      <PaginaAzienda titolo="Integrazioni" icona={Plug}>
        <AspettoImpostazioni><AdminSettingsIntegrations /></AspettoImpostazioni>
      </PaginaAzienda>
    </PlatformCompanyProvider>
  );
}
