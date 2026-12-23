import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { FinanceData } from "@/hooks/useCruscottoData";
import { useNavigate } from "react-router-dom";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

function fmtEur(n: number) {
  return new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
}

// Al suo posto, dal 23/12/2026, c'è «Soldi in arrivo e in uscita» (Previsionale): il tipo resta con lui.
interface CashFlowForecastData {
  incoming30: number; incoming60: number; incoming90: number;
  daPianificare: number; daPianificareRate: number;
  monthRevenue: number; quarterRevenue: number; ytdRevenue: number;
}

interface Props {
  /** Non più mostrato qui: cash flow netto, burn rate e margine sono nel
   *  «Bilancio mese corrente» accanto (FinanzaCashFlow). */
  finance?: FinanceData;
  cashFlowForecast: CashFlowForecastData | null;
  isLoading?: boolean;
}

/**
 * Incassi attesi a 30/60/90 giorni (scheda Finanza del Cruscotto). Prima si
 * chiamava «Finanza & Cash Flow» come il blocco accanto e ne ripeteva il cash
 * flow netto, entrate e uscite, il burn rate e il margine (79,4% da una parte
 * «lordo», dall'altra «ponderato»): gli stessi numeri due volte a 20cm.
 */
export function CashFlowForecast({ cashFlowForecast, isLoading }: Props) {
  const t = useT();
  const navigate = useNavigate();

  if (isLoading) return (
    <Card>
      <CardContent className="p-3 space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-20 w-full" />
      </CardContent>
    </Card>
  );

  const forecast = cashFlowForecast ?? { incoming30: 0, incoming60: 0, incoming90: 0, daPianificare: 0, daPianificareRate: 0, monthRevenue: 0, quarterRevenue: 0, ytdRevenue: 0 };
  const maxIncoming = Math.max(forecast.incoming90, 1);

  return (
    <Card>
      <CardHeader className="p-3 pb-2 flex flex-row items-center justify-between">
        <CardTitle className="flex items-baseline gap-2 text-sm font-semibold">{t("Incassi attesi dalle rate")} <span className="text-[11px] font-medium text-muted-foreground/80">{t("prossimi 90 giorni · IVA inclusa")}</span></CardTitle>
        <button
          onClick={() => navigate("/azienda/scadenzario")}
          className="text-xs text-primary hover:text-primary/80 transition-colors"
        >
          {t("Dettaglio →")}
        </button>
      </CardHeader>
      <CardContent className="p-3 pt-0 space-y-3">
        {/* Forecast bars */}
        <div className="space-y-2">
          {/* Universo diverso dallo scaduto qui sotto, e scritto: qui le sole rate delle commesse
              (finanziaria compresa), là il Previsionale con scadenze e fatture. */}
          <p className="text-xs text-muted-foreground">{t("Cumulati · solo le rate delle commesse: le altre scadenze e le fatture senza rata sono nel Previsionale, come lo scaduto.")}</p>
          {forecast.incoming90 > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { label: t("Entro 30gg"), value: forecast.incoming30 },
                { label: t("Entro 60gg"), value: forecast.incoming60 },
                { label: t("Entro 90gg"), value: forecast.incoming90 },
              ].map(({ label, value }) => (
                <div key={label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium tabular-nums text-foreground">{fmtEur(value)}</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(4, (value / maxIncoming) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic">
              {t("Nessuna rata di pagamento pianificata nei prossimi 90 giorni.")}
            </p>
          )}
        </div>
        {forecast.daPianificare > 0 && (
          <button
            type="button"
            onClick={() => navigate("/azienda/ordini")}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-left text-xs hover:bg-muted/50"
          >
            <span className="text-muted-foreground">
              {forecast.daPianificareRate === 1 ? t("Da pianificare: {n} rata senza data", { n: forecast.daPianificareRate }) : t("Da pianificare: {n} rate senza data", { n: forecast.daPianificareRate })}
            </span>
            <span className="font-semibold tabular-nums text-foreground">{fmtEur(forecast.daPianificare)}</span>
          </button>
        )}
      </CardContent>
    </Card>
  );
}
