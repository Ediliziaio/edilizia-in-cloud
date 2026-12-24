/**
 * AdminMioProfilo — pagina profilo personale per membri del team superadmin.
 *
 * Replica MioProfilo (lato azienda) sotto PlatformCompanyProvider →
 * ogni membro del team EdiliziaInCloud (Florin + collaboratori superadmin)
 * può:
 *   • Modificare i suoi dati personali
 *   • Configurare 2FA e sicurezza account
 *   • Collegare i suoi calendari Google/Outlook
 *   • Collegare le sue caselle email Gmail/Outlook (OAuth) → arrivano in
 *     /admin/email (3-pane client) come email personali di quel utente
 *   • Configurare le notifiche personali
 *
 * Le connessioni OAuth restano scoped a (PLATFORM_ADMIN_COMPANY_ID, user_id)
 * → ogni membro vede SOLO le sue email collegate, mai quelle degli altri.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Bell, CalendarDays, Languages, Mail, Shield, User } from "lucide-react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { AspettoImpostazioni } from "@/components/admin/settings/AspettoImpostazioni";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MioProfilo = lazy(
  () => import("@/pages/azienda/impostazioni/MioProfilo"),
);

/** Le stesse schede di MioProfilo: calendari e caselle si collegano solo dal computer. */
const SCHEDE = [
  { id: "profilo", label: "Profilo", icon: User },
  { id: "sicurezza", label: "Sicurezza", icon: Shield },
  { id: "calendari", label: "Calendari", icon: CalendarDays, soloDesktop: true },
  { id: "email", label: "Email", icon: Mail, soloDesktop: true },
  { id: "notifiche", label: "Notifiche", icon: Bell },
  { id: "lingua", label: "Lingua", icon: Languages },
];

export default function AdminMioProfilo() {
  const t = useT();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const voci = SCHEDE.filter((s) => !(isMobile && s.soloDesktop)).map(({ id, label, icon }) => ({ id, label: t(label), icon }));
  const scelta = voci.find((v) => v.id === searchParams.get("tab"))?.id ?? "profilo";

  return (
    <PlatformCompanyProvider>
      <PaginaAzienda titolo={t("Il mio profilo")} icona={User}
        schede={{
          label: t("Il mio profilo"), voci, scelta,
          onCambia: (id) => setSearchParams((prima) => { const dopo = new URLSearchParams(prima); dopo.set("tab", id); return dopo; }, { replace: true }),
        }}>
        <TabsContent value={scelta} className="mt-0 space-y-3">
          <AspettoImpostazioni>
            <Suspense fallback={<Skeleton className="h-[600px] w-full" />}>
              <MioProfilo schedeInTestata />
            </Suspense>
          </AspettoImpostazioni>
        </TabsContent>
      </PaginaAzienda>
    </PlatformCompanyProvider>
  );
}
