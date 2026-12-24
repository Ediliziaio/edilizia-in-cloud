import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Loader2, FileText } from "lucide-react";
import { lazy, Suspense } from "react";

// Riuso della pagina /azienda: PlatformCompanyProvider sovrascrive
// effectiveCompany sulla Platform Admin CRM, così i form (e i lead che
// generano) finiscono nel CRM del super-admin senza duplicare logica.
const SettingsFormBuilder = lazy(() => import("@/pages/azienda/settings/SettingsFormBuilder"));

export default function AdminFormBuilder() {
  const { hasAccess, permLoading } = useAdminMarketing();

  if (permLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <FileText className="h-12 w-12 text-muted-foreground/40 mb-4" />
        <h2 className="text-lg font-semibold text-muted-foreground">Accesso negato</h2>
      </div>
    );
  }

  return (
    <PlatformCompanyProvider>
      <PaginaAzienda titolo="Form Builder" icona={FileText}>
        <p className="text-xs text-muted-foreground">
          Moduli da incorporare nei tuoi siti (Marketing Edile, Vendita Edile…): i lead entrano nel CRM piattaforma con tag, assegnazione e link di uscita.
        </p>
        <Suspense
          fallback={
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          }
        >
          <SettingsFormBuilder />
        </Suspense>
      </PaginaAzienda>
    </PlatformCompanyProvider>
  );
}
