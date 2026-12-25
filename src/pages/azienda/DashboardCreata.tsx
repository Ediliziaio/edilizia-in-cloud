/** Una dashboard creata (`/azienda/cruscotto?d=…`), con la stessa cornice e gli stessi riquadri delle quattro. */
import { useMemo } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { LayoutDashboard, Lock, WifiOff } from "lucide-react";
import { AreeInUso } from "@/components/dashboard/AreeInUso";
import { Blocchi } from "@/components/dashboard/Blocchi";
import { AttesaCruscotto } from "@/components/dashboard/CorniceCruscotti";
import { Modifica, type Ambito } from "@/components/dashboard/Modifica";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { FeatureRoute } from "@/components/auth/FeatureRoute";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiBlocchi, scriviBlocchi } from "@/lib/cruscotto/blocchi";
import { areeVisibili } from "@/lib/cruscotto/schede";
import { useDashboard, useDashboards, useSaveDashboard } from "@/lib/dashboardBuilder/hooks";
import { dashboardPredefinita, getSmartCruscottoPath } from "@/lib/dashboardRouting";

export default function DashboardCreata() {
  const [indirizzo] = useSearchParams();
  const permessi = usePermissions();
  const { role } = useAuth();
  const id = indirizzo.get("d");
  // La stessa lettura della cornice: qui serve solo a sapere quale si apre per prima.
  const { isEnabled } = useFeatureAccess("dashboard_builder_v1");
  const elenco = useDashboards(!id && isEnabled && areeVisibili(permessi).size > 0);
  if (permessi.isLoading || (!id && elenco.isLoading)) return <AttesaCruscotto />;
  if (!id) {
    const prima = dashboardPredefinita(elenco.data);
    return <Navigate to={prima ? `/azienda/cruscotto?d=${prima.id}` : getSmartCruscottoPath(permessi, role)} replace />;
  }
  // La chiave: passando da una dashboard all'altra si riparte puliti.
  return <FeatureRoute featureKey="dashboard_builder_v1"><Creata key={id} id={id} /></FeatureRoute>;
}

function Creata({ id }: { id: string }) {
  const t = useT();
  const telefono = useIsMobile();
  const { solaLettura } = usePermissions();
  const [indirizzo, setIndirizzo] = useSearchParams();
  const { data, error, isLoading, isFetching, refetch } = useDashboard(id);
  const salva = useSaveDashboard();
  const blocchi = useMemo(() => leggiBlocchi(data?.version?.layout?.widgets), [data]);

  if (isLoading) return <AttesaCruscotto />;
  if (!data?.dashboard) {
    // Il database lo dice col codice: non è tua, non c'è più. Tutto il resto è una lettura da rifare.
    const codice = (error as { code?: string } | null)?.code;
    if (codice === "42501") return <PaginaVuota icona={Lock}>{t("Questa dashboard non è condivisa con te. Chiedi a chi l'ha creata di darla a tutta l'azienda.")}</PaginaVuota>;
    if (codice === "22023") return <PaginaVuota icona={LayoutDashboard}>{t("Questa dashboard non c'è più: è stata eliminata.")}</PaginaVuota>;
    return <PaginaVuota icona={WifiOff} azione={<Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t("Riprova")}</Button>}>{t("Non riesco a leggere questa dashboard. Quello che c'è dentro non è andato perso.")}</PaginaVuota>;
  }
  const { name, scope } = data.dashboard;
  if (indirizzo.get("modifica") === "1" && data.can_edit && !telefono && !solaLettura) {
    return (
      <Modifica
        nome={name} conNome blocchi={blocchi} ambito={scope as Ambito}
        salva={(x) => salva.mutateAsync({
          dashboardId: id, name: x.nome,
          scope: x.ambito,
          // Cambiato solo il nome, il disegno torna com'era arrivato, carattere per carattere.
          layout: JSON.stringify(x.blocchi) === JSON.stringify(blocchi) ? data.version.layout : { ...data.version.layout, widgets: scriviBlocchi(x.blocchi) },
        })}
        chiudi={() => setIndirizzo({ d: id }, { replace: true })}
      />
    );
  }
  return (
    <div className="space-y-3">
      <AreeInUso blocchi={blocchi}>{(aree) => <Blocchi blocchi={blocchi} aree={aree} />}</AreeInUso>
    </div>
  );
}
