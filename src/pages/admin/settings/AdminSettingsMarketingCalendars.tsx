import { useSearchParams } from "react-router-dom";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import AdminGoogleCalendarPolicies from "@/components/admin/settings/AdminGoogleCalendarPolicies";
import SettingsMarketingCalendars from "@/pages/azienda/settings/SettingsMarketingCalendars";

export default function AdminSettingsMarketingCalendars() {
  const [parametri] = useSearchParams();
  // Le regole valide per tutte le aziende non c'entrano con gli orari e gli spostamenti dei nostri calendari.
  const conRegole = !["availability", "preferences"].includes(parametri.get("tab") ?? "");
  return (
    <PlatformCompanyProvider>
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Calendari marketing</h1>
          <p className="text-sm text-muted-foreground">I calendari su cui i clienti prenotano una demo o una chiamata con noi.</p>
        </div>
        <SettingsMarketingCalendars />
        {conRegole && <AdminGoogleCalendarPolicies />}
      </div>
    </PlatformCompanyProvider>
  );
}
