import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useForecastLedger } from "@/hooks/useForecastLedger";
import { formatCurrency } from "@/lib/formatters";
import { Link } from "react-router-dom";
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
  return (
    <Link
      to="/azienda/tesoreria?tab=previsioni"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm"
    >
      <span>
        <b>{t("Rate ancora da pagare")}</b>
        <span className="block text-xs text-muted-foreground">
          {t(
            "Solo rate dei costi in scadenza nel periodo, dopo gli acconti e con IVA dove prevista.",
          )}{" "}
          {!!stimati && t("Stime incluse") + " · " + stimati}
        </span>
      </span>
      <b className="tabular-nums">
        {isPending
          ? t("Calcolo…")
          : !righe || isError || data.issues.length
            ? t("Verifica le fonti")
            : formatCurrency(righe.reduce((s, m) => s + m.cents, 0) / 100)}{" "}
        ↗
      </b>
    </Link>
  );
}
