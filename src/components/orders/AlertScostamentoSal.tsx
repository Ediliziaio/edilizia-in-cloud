/**
 * Alert «scostamento SAL» di controllo di gestione: confronta l'avanzamento
 * fisico dichiarato con i costi già consumati (consuntivo / costo previsto).
 * La soglia la decide l'azienda in Impostazioni → Modelli preventivi e contratti → Approvazioni
 * (sal_scostamento_enabled / sal_tolleranza_perc). Finora quella scelta non
 * era mostrata da nessuna parte: questo componente la rende viva sulla commessa.
 *
 * Non si mostra sotto il 15% di avanzamento (la stima è rumore) né senza costo
 * previsto. Si legge da solo azienda e soglie; serve il permesso costi a chi lo monta.
 */
import { AlertTriangle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useGovernanceThresholds } from "@/hooks/useGovernanceThresholds";
import { scostamentoSalCommessa } from "@/lib/governance/thresholds";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  avanzamentoPerc: number | null;
  costoPrevisto: number;
  costoConsuntivo: number;
  className?: string;
}

export function AlertScostamentoSal({ avanzamentoPerc, costoPrevisto, costoConsuntivo, className }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { data: cfg } = useGovernanceThresholds(effectiveCompany?.id);
  if (!cfg) return null;
  const esito = scostamentoSalCommessa(cfg, { avanzamentoPerc, costoPrevisto, costoConsuntivo });
  if (!esito || !esito.alert) return null;
  const critico = esito.severita === "critico";
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-lg border p-3 text-sm",
        critico ? "border-rose-300 bg-rose-50 text-rose-900" : "border-orange-200 bg-orange-50 text-orange-900",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">{critico ? t("Scostamento SAL critico") : t("Scostamento SAL")}</p>
        <p>{esito.messaggio}</p>
      </div>
    </div>
  );
}
