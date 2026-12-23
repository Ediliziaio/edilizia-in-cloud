/** Una dashboard creata (`/azienda/cruscotto?d=…`), con la stessa cornice e gli stessi riquadri delle quattro. */
import { useMemo } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";
import { AreeInUso } from "@/components/dashboard/AreeInUso";
import { Blocchi } from "@/components/dashboard/Blocchi";
import { AttesaCruscotto } from "@/components/dashboard/CorniceCruscotti";
import { Modifica } from "@/components/dashboard/Modifica";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { FeatureRoute } from "@/components/auth/FeatureRoute";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiBlocchi, scriviBlocchi } from "@/lib/cruscotto/blocchi";
import { tintaDashboard } from "@/lib/cruscotto/modelli";
import { useDashboard, useSaveDashboard } from "@/lib/dashboardBuilder/hooks";
import { getSmartCruscottoPath } from "@/lib/dashboardRouting";

export default function DashboardCreata() {
  const [indirizzo] = useSearchParams();
  const permessi = usePermissions();
  const { role } = useAuth();
  const id = indirizzo.get("d");
  if (permessi.isLoading) return <AttesaCruscotto />;
  if (!id) return <Navigate to={getSmartCruscottoPath(permessi, role)} replace />;
  // La chiave: passando da una dashboard all'altra si riparte puliti.
  return <FeatureRoute featureKey="dashboard_builder_v1"><Creata key={id} id={id} /></FeatureRoute>;
}

function Creata({ id }: { id: string }) {
  const t = useT();
  const telefono = useIsMobile();
  const { solaLettura } = usePermissions();
  const [indirizzo, setIndirizzo] = useSearchParams();
  const { data, isLoading, isFetching, refetch } = useDashboard(id);
  const salva = useSaveDashboard();
  const blocchi = useMemo(() => leggiBlocchi(data?.version?.layout?.widgets), [data]);

  if (isLoading) return <AttesaCruscotto />;
  if (!data?.dashboard) {
    return <PaginaVuota icona={LayoutDashboard} azione={<Button type="button" size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>{t("Riprova")}</Button>}>{t("Questa dashboard non si apre: può essere stata eliminata, o non è condivisa con te.")}</PaginaVuota>;
  }
  const { name, scope, icon } = data.dashboard;
  const tinta = tintaDashboard(icon);
  if (indirizzo.get("modifica") === "1" && data.can_edit && !telefono && !solaLettura) {
    return (
      <Modifica
        nome={name} conNome blocchi={blocchi} ambito={scope === "personal" ? "personal" : "company"} tinta={tinta}
        salva={(x) => salva.mutateAsync({ dashboardId: id, name: x.nome, scope: x.ambito, layout: { widgets: scriviBlocchi(x.blocchi) } })}
        chiudi={() => setIndirizzo({ d: id }, { replace: true })}
      />
    );
  }
  return (
    <div className="space-y-3">
      <AreeInUso blocchi={blocchi}>{(aree) => <Blocchi blocchi={blocchi} aree={aree} tinta={tinta} />}</AreeInUso>
    </div>
  );
}
