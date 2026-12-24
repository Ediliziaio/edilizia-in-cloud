import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useForecastLedger } from "@/hooks/useForecastLedger";
import { letturaCompleta } from "@/lib/finance/caricaPrevisionale";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { useNavigate } from "react-router-dom";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function ResiduoTesoreria({ dal, al }: { dal: string; al: string }) {
  const p = usePermissions();
  return p.canViewForecast && p.canViewTesoreria && p.canViewBankBalances ? (
    <Abilitato dal={dal} al={al} />
  ) : null;
}
function Abilitato({ dal, al }: { dal: string; al: string }) {
  const tes = useFeatureAccess("tesoreria");
  return tes.isEnabled && !tes.isPreview ? <Residui dal={dal} al={al} /> : null;
}
function Residui({ dal, al }: { dal: string; al: string }) {
  const t = useT(),
    vai = useNavigate(),
    { data, isError, isPending } = useForecastLedger();
  const righe = data?.movements.filter(
    (m) =>
      m.costId &&
      m.direction === "out" &&
      !m.possibleDuplicate &&
      m.date &&
      m.date >= dal &&
      m.date <= al,
  );
  const stimati = righe?.filter((m) => m.estimated).length;
  const testo = isPending
    ? t("Calcolo…")
    : !righe || isError || !letturaCompleta(data)
      ? t("Verifica le fonti")
      : formatEuroRiquadro(righe.reduce((s, m) => s + m.cents, 0) / 100);
  const nota =
    t("Rate ancora da pagare") + ". " + t("Solo rate dei costi in scadenza nel periodo, dopo gli acconti e con IVA dove prevista.") +
    (stimati ? " " + t("Stime incluse") + " · " + stimati : "");
  return (
    <OperationalSummaryMetric
      label={t("Da pagare")}
      value={testo}
      hint={nota}
      tone="blue"
      onClick={() => vai("/azienda/tesoreria?tab=previsioni")}
    />
  );
}
