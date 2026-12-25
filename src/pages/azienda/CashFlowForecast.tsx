import { useAuth } from "@/contexts/AuthContext";
import { useForecastLedger } from "@/hooks/useForecastLedger";
import { ForecastWorkspace } from "@/components/forecast/ForecastWorkspace";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

/** Titolo e icona ci sono già mentre i dati arrivano; dentro Tesoreria il titolo è quello della sua testata. */
function Cornice({ children }: { children: ReactNode }) {
  const t = useT();
  if (useLocation().pathname.includes("/tesoreria")) return <div className="space-y-3">{children}</div>;
  return <PaginaAzienda titolo={t("Previsionale di cassa")} icona={TrendingUp}>{children}</PaginaAzienda>;
}

export default function CashFlowForecast() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const query = useForecastLedger();
  if (!effectiveCompany?.id)
    return (
      <p className="p-6 text-sm text-muted-foreground">
        {t("Seleziona un’azienda per consultare il previsionale.")}
      </p>
    );
  if (query.isPending)
    return (
      <Cornice>
        <div className="space-y-3" aria-label={t("Caricamento previsionale")}>
          <Skeleton className="h-12 rounded-xl max-sm:h-9" />
          <Skeleton className="h-[52px] rounded-xl" />
          <Skeleton className="h-[52px] rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </Cornice>
    );
  if (query.isError || !query.data)
    return (
      <Cornice>
      <div
        role="alert"
        className="space-y-3 rounded-xl border border-destructive/30 bg-card p-6"
      >
        <h2 className="text-lg font-semibold">
          {t("Il previsionale non è disponibile")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("Riprova a caricare i dati. Gli importi mancanti non vengono sostituiti con valori zero.")}
        </p>
        <Button
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {t("Riprova")}
        </Button>
      </div>
      </Cornice>
    );
  return (
    <ForecastWorkspace
      key={query.data.companyId}
      data={query.data}
      refreshing={query.isFetching}
      onRefresh={() => void query.refetch()}
    />
  );
}
