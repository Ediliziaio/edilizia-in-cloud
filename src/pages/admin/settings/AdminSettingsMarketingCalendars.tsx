import { useSearchParams } from "react-router-dom";
import { CalendarDays, Clock, Link2, Route } from "lucide-react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import AdminGoogleCalendarPolicies from "@/components/admin/settings/AdminGoogleCalendarPolicies";
import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import MarketingCalendarsConfig from "@/components/settings/MarketingCalendarsConfig";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Le schede di MarketingCalendarsConfig, con gli stessi valori nell'indirizzo (?tab=). */
const SCHEDE = [
  { id: "calendars", label: "Calendari", icon: CalendarDays },
  { id: "availability", label: "Orari", icon: Clock },
  { id: "preferences", label: "Spostamenti", icon: Route },
  { id: "connections", label: "Collegamenti", icon: Link2 },
];

export default function AdminSettingsMarketingCalendars() {
  const t = useT();
  const [parametri, setParametri] = useSearchParams();
  const scelta = SCHEDE.find((s) => s.id === parametri.get("tab"))?.id ?? "calendars";
  // Le regole valide per tutte le aziende non c'entrano con gli orari e gli spostamenti dei nostri calendari.
  const conRegole = scelta === "calendars" || scelta === "connections";
  const cambia = (id: string) => {
    const dopo = new URLSearchParams(parametri);
    if (id === "calendars") dopo.delete("tab");
    else dopo.set("tab", id);
    setParametri(dopo);
  };
  return (
    <PlatformCompanyProvider>
      <PaginaAzienda titolo="Calendari marketing" icona={CalendarDays}
        schede={{ label: "Sezioni calendari marketing", voci: SCHEDE.map((s) => ({ ...s, label: t(s.label) })), scelta, onCambia: cambia }}>
        <TabsContent value={scelta} className="mt-0">
          <AspettoImpostazioni>
            <MarketingCalendarsConfig schedeInTestata />
            {conRegole && <AdminGoogleCalendarPolicies />}
          </AspettoImpostazioni>
        </TabsContent>
      </PaginaAzienda>
    </PlatformCompanyProvider>
  );
}
