import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { TrendingUp, AlertTriangle, BarChart3,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, Cell, LabelList,
} from "recharts";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { useMarginData } from "@/hooks/useMarginData";
import { useBreakEvenHistorical } from "@/hooks/useBreakEvenHistorical";
import { useId, useState } from "react";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { COLORI_GRAFICO, TESTO_ASSE, TooltipScheda, defsGrafico, idSvg } from "@/components/charts/grafici/comune";
import { format } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Nome del mese (1-12) nella lingua di chi guarda. */
function monthLabel(m: number): string {
  if (m <= 0 || m > 12) return "—";
  const nome = format(new Date(2000, m - 1, 1), "LLLL", { locale: dateFnsCampo() });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}
function monthShort(m: number): string {
  const nome = format(new Date(2000, m - 1, 1), "LLL", { locale: dateFnsCampo() }).replace(/\.$/, "");
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// ─── BreakdownCostiFissi ──────────────────────────────────────────────────────

function BreakdownCostiFissi({
  fixedCosts,
  personale,
  avgMarginPercent,
  totalFixedCostsMonthly,
}: {
  fixedCosts: { category: string; amount: number }[];
  personale: { lordo: number; vociEscluse: number; quotaNelleCommesse: number; residuo: number };
  avgMarginPercent: number;
  totalFixedCostsMonthly: number;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      {/* 21/12/2026: il personale una volta sola (costiFissiPareggio). Il margine è già al
          netto delle ore interne dei rapportini: qui resta solo lo stipendio che le commesse
          non hanno già assorbito, e le voci «Stipendi/Personale» non si sommano all'anagrafica. */}
      {personale.lordo > 0 && (
        <div className="py-1 border-b">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {t("👥 Stipendi dipendenti")}
            </span>
            <span className="font-medium">{t("{importo}/mese", { importo: formatCurrency(personale.residuo) })}</span>
          </div>
          {(personale.quotaNelleCommesse > 0 || personale.vociEscluse > 0) && (
            <p className="text-[11px] text-muted-foreground leading-snug">
              {personale.quotaNelleCommesse > 0 && t("{lordo} meno {quota} di ore già nei rapportini delle commesse (media 12 mesi): il personale pesa una volta sola.", {
                lordo: formatCurrency(personale.lordo),
                quota: formatCurrency(personale.quotaNelleCommesse),
              })}
              {personale.quotaNelleCommesse > 0 && personale.vociEscluse > 0 && " "}
              {personale.vociEscluse > 0 && t("Voci di personale dei costi fissi ({importo}) non sommate: gli stipendi vengono dall'anagrafica.", {
                importo: formatCurrency(personale.vociEscluse),
              })}
            </p>
          )}
        </div>
      )}
      {fixedCosts.map(fc => (
        <div key={fc.category} className="flex items-center justify-between text-sm py-1 border-b last:border-0">
          <span className="text-muted-foreground">{fc.category}</span>
          <span className="font-medium">{t("{importo}/mese", { importo: formatCurrency(fc.amount) })}</span>
        </div>
      ))}
      <div className="flex items-center justify-between text-sm py-2 bg-muted/30 rounded-lg px-3 mt-1">
        <span className="font-semibold">{t("Totale costi fissi")}</span>
        <span className="font-bold text-base">{t("{importo}/mese", { importo: formatCurrency(totalFixedCostsMonthly) })}</span>
      </div>
      <p className="text-xs text-muted-foreground pt-1">
        {t("Margine lordo usato per il calcolo:")}{" "}
        <strong>{avgMarginPercent.toFixed(1)}%</strong>
        {" "}{t("(commesse con costi registrati · al netto di merce e squadre esterne)")}
      </p>
    </div>
  );
}

// ─── StoricoAnniChart ─────────────────────────────────────────────────────────

function StoricoAnniChart({
  data,
}: {
  data: {
    year: number;
    totalRevenue: number;
    breakEvenAnnual: number;
    breakEven?: number | null;
    breakEvenMonthOfYear: number;
    reachedBreakEven: boolean;
  }[];
}) {
  const t = useT();
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-32 text-muted-foreground text-sm">
        {t("Nessun dato storico disponibile.")}
      </div>
    );
  }

  const maxBE = Math.max(...data.map(d => d.breakEvenAnnual), 1);

  const chartData = data.map(d => ({
    anno: String(d.year),
    Fatturato: Math.round(d.totalRevenue),
    "Break-Even": Math.round(d.breakEvenAnnual),
    reachedBreakEven: d.reachedBreakEven,
    senzaPareggio: d.breakEven === null,
    meseLabel: d.breakEvenMonthOfYear <= 12
      ? monthShort(d.breakEvenMonthOfYear)
      : "—",
  }));

  return (
    <div className="space-y-2">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={chartData} margin={{ top: 24, right: 16, left: 0, bottom: 0 }} barCategoryGap="28%">
          {defsGrafico(id, { ok: COLORI_GRAFICO.blu, ko: COLORI_GRAFICO.rosso })}
          <CartesianGrid fill={`url(#${id}-punti)`} vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 6" />
          <XAxis dataKey="anno" tick={TESTO_ASSE} axisLine={false} tickLine={false} tickMargin={8} />
          <YAxis
            tick={TESTO_ASSE}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatCurrencyCompact}
            width={56}
          />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
            content={(p) => <TooltipScheda active={p.active} payload={p.payload as never} label={p.label} />}
          />
          <ReferenceLine
            y={maxBE}
            stroke="hsl(var(--destructive))"
            strokeDasharray="4 3"
            label={{ value: t("Pareggio"), position: "right", fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
          />
          <Bar dataKey="Fatturato" name={t("Venduto")} radius={[6, 6, 2, 2]} maxBarSize={56} isAnimationActive={!fermo} animationDuration={800}>
            {chartData.map((entry, index) => (
              <Cell
                key={`cell-${index}`}
                fill={entry.senzaPareggio ? "hsl(var(--muted-foreground) / 0.35)" : `url(#${id}-barra-${entry.reachedBreakEven ? "ok" : "ko"})`}
              />
            ))}
            <LabelList
              dataKey="meseLabel"
              position="top"
              style={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm bg-primary" />
          {t("Pareggio raggiunto")}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm bg-destructive/70" />
          {t("Sotto il punto di pareggio")}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm bg-muted-foreground/40" />
          {t("Pareggio non calcolabile")}
        </span>
        <span className="text-[11px]">{t("Etichetta = mese di pareggio di quell'anno")}</span>
      </div>
    </div>
  );
}

// ─── PuntoDiPareggio (main export) ───────────────────────────────────────────

export function PuntoDiPareggio() {
  const t = useT();
  const {
    isLoading,
    isError,
    avgMarginPercent,
    fixedCosts,
    personale,
    totalFixedCostsMonthly,
    breakEvenRevenue,
    breakEvenAnnual,
    breakEvenMonthOfYear,
    currentMonthlyRevenue,
    breakEvenDelta,
    statoPareggio,
  } = useMarginData();

  // Lo storico sta nel riquadro richiudibile: si legge solo quando lo si apre (18/12/2026).
  const [storicoAperto, setStoricoAperto] = useState(false);
  const { historicalData, isLoading: loadingHist, isError: erroreStorico } = useBreakEvenHistorical({
    costiFissiMensili: totalFixedCostsMonthly,
    attivo: storicoAperto,
  });

  // 18/12/2026: «sopra il pareggio» solo se un pareggio c'è. Con margine negativo il
  // pareggio usciva 0 €, il venduto risultava «sopra» e il riquadro era verde.
  const calcolabile = statoPareggio === "calcolabile";
  const margineNonPositivo = statoPareggio === "margine_non_positivo";
  const isAboveBreakEven = calcolabile && breakEvenDelta >= 0;
  const deltaLabel = isAboveBreakEven
    ? t("+{importo} sopra il punto di pareggio", { importo: formatCurrency(breakEvenDelta) })
    : t("{importo} sotto il punto di pareggio", { importo: formatCurrency(Math.abs(breakEvenDelta)) });

  const profitFromMonth = breakEvenMonthOfYear < 12 ? breakEvenMonthOfYear + 1 : null;
  const coperturaPct = breakEvenRevenue > 0 ? Math.round((currentMonthlyRevenue / breakEvenRevenue) * 100) : 0;

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }

  // 23/12/2026: una lettura fallita non è «nessun dato» né un pareggio provvisorio.
  if (isError) {
    return (
      <Card data-stato-pareggio="errore">
        <CardContent className="p-3 text-sm text-muted-foreground">
          {t("Numeri non disponibili in questo momento: ricarica la pagina tra poco.")}
        </CardContent>
      </Card>
    );
  }

  const noData = statoPareggio === "dati_mancanti";

  return (
    <div className="space-y-3">

      {/* 08/11/2026: tre schede (pareggio mensile, annuale — lo stesso numero
          per dodici —, mese di pareggio) e un calendario dell'anno che ripeteva
          il mese di pareggio diventano un riquadro solo: quanto devi fatturare al
          mese, quanto fatturi, e una barra che dice a che punto sei. */}
      <Card className={noData ? "" : isAboveBreakEven ? "border-emerald-200" : "border-red-200"} data-stato-pareggio={statoPareggio}>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm font-semibold">
            <span>{t("Punto di pareggio")}</span>
            <span className="text-[11px] font-medium text-muted-foreground/80">{t("Al mese · media degli ultimi 12 mesi")}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          {noData ? (
            <p className="text-sm text-muted-foreground">{t("Dati insufficienti.")}</p>
          ) : margineNonPositivo ? (
            <div role="alert" className="space-y-3">
              <p className="flex items-start gap-2 text-sm font-medium text-red-700 dark:text-red-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t("Il margine delle commesse non è positivo ({pct}%): con questi margini il venduto non copre i costi fissi, a qualsiasi volume. Il punto di pareggio non si può calcolare.", { pct: avgMarginPercent.toFixed(1) })}</span>
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Costi fissi mensili")}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{formatCurrency(totalFixedCostsMonthly)}</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Venduto medio al mese")}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{formatCurrency(currentMonthlyRevenue)}</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t("Margine sulle commesse degli ultimi 24 mesi con costi registrati. Venduto: valore delle commesse, IVA esclusa.")}</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Venduto necessario per coprire i costi fissi")}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{formatCurrency(breakEvenRevenue)}</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Venduto medio al mese")}</p>
                  <p className={`mt-1 text-2xl font-bold tabular-nums ${isAboveBreakEven ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>{formatCurrency(currentMonthlyRevenue)}</p>
                </div>
              </div>
              <div>
                <div className="relative h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={t("Costi fissi coperti al {coperturaPct}%", { coperturaPct: String(coperturaPct ?? "") })}>
                  <div
                    className={`cg-barra-cresce h-full rounded-full bg-gradient-to-r ${isAboveBreakEven ? "from-emerald-400 to-emerald-600" : "from-red-400 to-red-600"}`}
                    style={{ width: `${Math.min(100, coperturaPct)}%` }}
                  />
                </div>
                <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                  <span>{t("Costi fissi coperti al {pct}%", { pct: coperturaPct })}</span>
                  <span className={isAboveBreakEven ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>{deltaLabel}</span>
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                {breakEvenMonthOfYear > 12
                  ? t("Con questo ritmo i costi fissi dell'anno non vengono coperti.")
                  : profitFromMonth
                    ? <>{t("Pareggio a {valore}: da {valore2} si guadagna.", { valore: monthLabel(breakEvenMonthOfYear).toLowerCase(), valore2: monthLabel(profitFromMonth).toLowerCase() })}</>
                    : t("Pareggio a dicembre.")}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {noData && (
        <Card className="border-dashed border-amber-300 bg-amber-50/30 dark:bg-amber-950/20">
          <CardContent className="p-3 pt-0 py-6 text-center">
            <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">
              {t("Per calcolare il punto di pareggio sono necessari ordini con i costi di acquisto e costi fissi aziendali configurati.")}
            </p>
          </CardContent>
        </Card>
      )}

      {!noData && (
        <>
          <details className="rounded-lg border bg-background" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setStoricoAperto(true); }}>
            <summary className="cursor-pointer px-3 py-3 text-sm font-medium">{t("Costi fissi, calcolo e storico degli anni · {totalFixedCostsMonthly}/mese di costi fissi", { totalFixedCostsMonthly: formatCurrency(totalFixedCostsMonthly) })}</summary>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* ── Sezione C: Breakdown Costi Fissi ──────────────────────── */}
            <Card>
              <CardHeader className="p-3 pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-primary" />
                  {t("Struttura dei Costi Fissi")}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-3 pt-0">
                <BreakdownCostiFissi
                  fixedCosts={fixedCosts}
                  personale={personale}
                  avgMarginPercent={avgMarginPercent}
                  totalFixedCostsMonthly={totalFixedCostsMonthly}
                />
              </CardContent>
            </Card>

            {/* ── Formula di calcolo ────────────────────────────────────── */}
            <Card className="bg-muted/20">
              <CardHeader className="p-3 pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  {t("🧮 Come viene calcolato")}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-3 pt-0 space-y-3 text-sm text-muted-foreground">
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span>{t("Costi fissi mensili")}</span>
                    <strong className="text-foreground">{formatCurrency(totalFixedCostsMonthly)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("Margine lordo medio %")}</span>
                    <strong className="text-foreground">{avgMarginPercent.toFixed(1)}%</strong>
                  </div>
                  <Separator />
                  <div className="flex justify-between font-medium text-foreground">
                    <span>{t("Break-even mensile")}</span>
                    <span>{calcolabile ? formatCurrency(breakEvenRevenue) : "—"}</span>
                  </div>
                  <div className="flex justify-between font-medium text-foreground">
                    <span>{t("Break-even annuale")}</span>
                    <span>{calcolabile ? formatCurrency(breakEvenAnnual) : "—"}</span>
                  </div>
                </div>
                <div className="pt-1 border-t text-xs space-y-1">
                  <p>
                    <strong>{t("Margine lordo")}</strong> {t("= Venduto delle commesse (IVA esclusa) − costi diretti registrati sulle commesse")}
                  </p>
                  <p>
                    <strong>{t("Costi fissi")}</strong> {t("gli stipendi dei dipendenti meno le ore già caricate sulle commesse, più le spese generali: ogni euro di personale conta una volta sola.")}
                  </p>
                  <p>
                    <strong>{t("Formula")}</strong>{t(": Break-even = Costi Fissi ÷ Margine%")}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
          {/* ── Sezione D: Storico Anni ──────────────────────────────────── */}
          <Card className="mt-3">
            <CardHeader className="p-3 pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" />
                {t("Storico annuale — Venduto e punto di pareggio")}
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {t("L'etichetta sopra ogni barra indica il mese in cui quell'anno hai raggiunto il pareggio.")}
              </p>
            </CardHeader>
            <CardContent className="p-3 pt-0">
              {loadingHist ? (
                <Skeleton className="h-44 w-full" />
              ) : erroreStorico ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{t("Storico non disponibile: la lettura non è riuscita.")}</p>
              ) : (
                <StoricoAnniChart data={historicalData} />
              )}
            </CardContent>
          </Card>
          </details>

        </>
      )}
    </div>
  );
}
