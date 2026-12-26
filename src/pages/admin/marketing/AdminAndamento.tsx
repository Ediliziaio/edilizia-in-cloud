/**
 * Vendite › Andamento (26/12/2026): una pagina sola al posto di «Dashboard CRM», «Report» e «Sales OS», che dicevano gli
 * stessi numeri con schede e periodi diversi. La sezione aperta sta in `?sezione=`, il periodo in `?periodo=`, comune a
 * tutte tranne Previsioni e Vendite, che scelgono anche date libere. I vecchi indirizzi arrivano qui da `RimandoAndamento`.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, Gauge, Handshake, LineChart, ListChecks, Loader2, MapPin, Megaphone, Package, Share2, Trophy, Users, Video } from "lucide-react";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { periodi } from "@/components/admin/report-lead/dati";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import type { SezioneCrm } from "./AdminMarketingCommercialDashboard";
import type { SezioneReport } from "./AdminMarketingReportistica";

const Crm = lazy(() => import("./AdminMarketingCommercialDashboard"));
const Report = lazy(() => import("./AdminMarketingReportistica"));
const Previsioni = lazy(() => import("@/pages/azienda/marketing/SalesOSDashboard"));
const ReportisticaPage = lazy(() => import("@/pages/azienda/ReportisticaPage"));

const SEZIONI = [
  { id: "panoramica", label: "Panoramica", icon: LineChart },
  { id: "riepilogo", label: "Da fare", icon: ListChecks, title: "Cosa aspetta qualcuno, il percorso di vendita e le settimane" },
  { id: "contatti", label: "Contatti", icon: Users },
  { id: "trattative", label: "Trattative", icon: Handshake },
  { id: "previsioni", label: "Previsioni", icon: Gauge, title: "Valore atteso, trattative ferme, contatti migliori e punteggio" },
  { id: "videochiamate", label: "Demo", icon: Video, title: "Videochiamate dimostrative" },
  { id: "abbonamenti", label: "Abbonamenti", icon: Building2, title: "Prove e abbonamenti" },
  { id: "prodotti", label: "Prodotti", icon: Package, title: "Prodotti, canali, zone e settori" },
  { id: "team", label: "Team", icon: Trophy },
  { id: "partner", label: "Partner", icon: Share2 },
  { id: "mappa", label: "Mappa", icon: MapPin },
  { id: "vendite", label: "Vendite", icon: Megaphone, title: "CRM e vendite, call center, venditori, Meta e Google Ads" },
] as const;
type Sezione = (typeof SEZIONI)[number]["id"];

const DEL_CRM: readonly Sezione[] = ["panoramica", "prodotti", "team", "partner", "mappa"] satisfies SezioneCrm[];
/** Le schede della vecchia Dashboard CRM: «?scheda=» è rimasto nei segnalibri. */
const VECCHIE: Record<string, Sezione> = { pipeline: "trattative", cluster: "prodotti", partner: "partner", team: "team", mappa: "mappa" };
const Attesa = () => <div role="status" aria-label="Caricamento" className="flex items-center justify-center py-20"><Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

export default function AdminAndamento() {
  const { hasAccess, permLoading } = useAdminMarketing();
  const [params, setParams] = useSearchParams();
  // «?tab=» è dei report di vendita: un vecchio indirizzo che ce l'ha apre quelli.
  const sezione: Sezione = params.has("tab") ? "vendite" : SEZIONI.find((s) => s.id === params.get("sezione"))?.id ?? VECCHIE[params.get("scheda") ?? ""] ?? "panoramica";

  if (permLoading) return <Attesa />;
  if (!hasAccess) return <div className="flex flex-col items-center justify-center py-20 text-center"><LineChart aria-hidden="true" className="mb-4 h-12 w-12 text-muted-foreground/40" /><h1 className="text-lg font-semibold text-muted-foreground">Accesso negato</h1></div>;

  return (
    <PaginaAzienda titolo="Andamento" icona={LineChart}
      schede={{
        label: "Sezioni dell’andamento", voci: SEZIONI, scelta: sezione, fitta: true,
        // Restano periodo e percorso; «dividi per» e gli altri filtri hanno voci diverse in ognuna e ripartono.
        onCambia: (v) => setParams((prima) => {
          const nuovi = new URLSearchParams();
          if (v !== "panoramica") nuovi.set("sezione", v);
          const periodo = prima.get("periodo"), percorso = prima.get("percorso");
          if (periodo && (periodo === "7" || periodo in periodi)) nuovi.set("periodo", periodo);
          if (percorso) nuovi.set("percorso", percorso);
          return nuovi;
        }, { replace: true }),
      }}>
      <TabsContent value={sezione} className="mt-0 space-y-3">
        <Suspense fallback={<Attesa />}>
          {DEL_CRM.includes(sezione) ? <Crm sezione={sezione as SezioneCrm} />
            : sezione === "previsioni" ? <PlatformCompanyProvider><Previsioni /></PlatformCompanyProvider>
            : sezione === "vendite" ? <>
              <p className="px-1 text-xs text-muted-foreground">Questi report leggono importo, venditore, preventivi e chiamate delle trattative: dove non sono compilati restano a zero.</p>
              <PlatformCompanyProvider><ReportisticaPage senzaTitolo /></PlatformCompanyProvider>
            </> : <Report sezione={sezione as SezioneReport} />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}
