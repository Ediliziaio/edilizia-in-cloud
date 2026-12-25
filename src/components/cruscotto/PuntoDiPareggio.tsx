import { formatNumero } from "@/lib/controlloGestione/formatCG";
import { useState } from "react";
import { format } from "date-fns";
import { AlertTriangle, ChevronDown, Target } from "lucide-react";
import { BarreConfronto, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarginData } from "@/hooks/useMarginData";
import { useBreakEvenHistorical } from "@/hooks/useBreakEvenHistorical";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { formatCurrency } from "@/lib/formatters";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

/** Nome del mese (1-12) nella lingua di chi guarda. */
const nomeMese = (m: number) => format(new Date(2000, m - 1, 1), "LLLL", { locale: dateFnsCampo() });

const VERDE = "text-emerald-700 dark:text-emerald-400";
const ROSSO = "text-red-700 dark:text-red-400";

function Cifra({ nome, valore, tono }: { nome: string; valore: string; tono?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{nome}</p>
      <p className={cn("mt-0.5 text-lg font-extrabold leading-tight tabular-nums text-foreground", tono)}>{valore}</p>
    </div>
  );
}

/**
 * Quanto bisogna acquisire al mese per coprire i costi fissi, e quanto si acquisisce davvero.
 * Tutto IVA esclusa: il margine con cui si divide è al netto dell'IVA.
 *
 * 08/11/2026: tre schede (pareggio mensile, annuale — lo stesso numero per dodici —, mese di
 * pareggio) e un calendario dell'anno sono diventati un riquadro solo.
 * 23/12/2026: gli anni passati sono righe, ognuna col SUO pareggio. Prima erano barre con una
 * linea sola, alta quanto il pareggio più alto: un anno sopra il suo pareggio stava sotto la linea.
 */
export function PuntoDiPareggio() {
  const t = useT();
  const {
    isLoading, isError, avgMarginPercent, fixedCosts, personale, totalFixedCostsMonthly,
    breakEvenRevenue, breakEvenMonthOfYear, currentMonthlyRevenue, breakEvenDelta, statoPareggio,
  } = useMarginData();

  // Gli anni passati si leggono solo quando si aprono (18/12/2026).
  const [aperto, setAperto] = useState(false);
  const { historicalData, isLoading: loadingHist, isError: erroreStorico } = useBreakEvenHistorical({
    costiFissiMensili: totalFixedCostsMonthly,
    attivo: aperto,
  });

  // 18/12/2026: «sopra il pareggio» solo se un pareggio c'è. Con margine negativo il
  // pareggio usciva 0 €, il venduto risultava «sopra» e il riquadro era verde.
  const calcolabile = statoPareggio === "calcolabile";
  const margineNonPositivo = statoPareggio === "margine_non_positivo";
  const isAboveBreakEven = calcolabile && breakEvenDelta >= 0;
  const coperturaPct = breakEvenRevenue > 0 ? Math.round((currentMonthlyRevenue / breakEvenRevenue) * 100) : 0;

  if (isLoading) return <Skeleton className="h-52 rounded-xl" />;
  if (isError) {
    return (
      <Pannello icona={Target} tinta={TINTA_DI.soldi} titolo={t("Punto di pareggio")}>
        <DatoNonLetto testo={t("Questo riquadro non è stato letto: non vuol dire che sia a zero.")} />
      </Pannello>
    );
  }
  if (statoPareggio === "dati_mancanti") {
    return (
      <Pannello icona={Target} tinta={TINTA_DI.soldi} titolo={t("Punto di pareggio")}>
        <div className="flex flex-1 flex-col items-center justify-center gap-1 py-6 text-center text-sm text-muted-foreground" data-stato-pareggio={statoPareggio}>
          <p>{t("Dati insufficienti.")}</p>
          <p className="max-w-md">{t("Servono le commesse con i loro costi e i costi fissi dell'azienda.")}</p>
        </div>
      </Pannello>
    );
  }

  return (
    <Pannello icona={Target} tinta={TINTA_DI.soldi} titolo={t("Punto di pareggio")} nota={t("al mese, IVA esclusa")}>
      <div className="space-y-2.5" data-stato-pareggio={statoPareggio}>
        {margineNonPositivo ? (
          <>
            <p role="alert" className={cn("flex items-start gap-2 text-sm font-medium", ROSSO)}>
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t("Il margine delle commesse non è positivo ({pct}%): con questi margini il venduto non copre i costi fissi, a qualsiasi volume. Il punto di pareggio non si può calcolare.", { pct: formatNumero(avgMarginPercent) })}</span>
            </p>
            <div className="grid grid-cols-2 gap-4">
              <Cifra nome={t("Costi fissi")} valore={formatEuroRiquadro(totalFixedCostsMonthly)} />
              <Cifra nome={t("Acquisito medio")} valore={formatEuroRiquadro(currentMonthlyRevenue)} />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Cifra nome={t("Da acquisire per coprire i costi fissi")} valore={formatEuroRiquadro(breakEvenRevenue)} />
              <Cifra nome={t("Acquisito medio, ultimi 12 mesi")} valore={formatEuroRiquadro(currentMonthlyRevenue)} tono={isAboveBreakEven ? VERDE : ROSSO} />
            </div>
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={t("Costi fissi coperti al {coperturaPct}%", { coperturaPct: String(coperturaPct) })}>
                <div className={cn("h-full rounded-full", isAboveBreakEven ? "bg-emerald-500" : "bg-red-500")} style={{ width: `${Math.min(100, coperturaPct)}%` }} />
              </div>
              <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                <span>{t("Costi fissi coperti al {pct}%", { pct: coperturaPct })}</span>
                <span className={cn("font-semibold", isAboveBreakEven ? VERDE : ROSSO)}>
                  {isAboveBreakEven
                    ? t("+{importo} sopra il punto di pareggio", { importo: formatEuroRiquadro(breakEvenDelta) })
                    : t("{importo} sotto il punto di pareggio", { importo: formatEuroRiquadro(Math.abs(breakEvenDelta)) })}
                </span>
              </p>
            </div>
            <p className="text-sm text-foreground">
              {breakEvenMonthOfYear > 12
                ? t("Con questo ritmo i costi fissi dell'anno non vengono coperti.")
                : breakEvenMonthOfYear < 12
                  ? t("Pareggio a {valore}: da {valore2} si guadagna.", { valore: nomeMese(breakEvenMonthOfYear), valore2: nomeMese(breakEvenMonthOfYear + 1) })
                  : t("Pareggio a dicembre.")}
            </p>
          </>
        )}

        <div className="border-t border-border/60 pt-1.5">
          <button
            type="button"
            aria-expanded={aperto}
            onClick={() => setAperto((x) => !x)}
            className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
          >
            {t("Come si calcola e gli anni passati")}
            <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform", aperto && "rotate-180")} />
          </button>
          {aperto && (
            <div className="eic-motion-enter space-y-4 pb-1 pt-2 text-sm">
              <div>
                <ul className="divide-y divide-border/60">
                  {/* Il personale una volta sola (costiFissiPareggio, 21/12/2026): qui solo lo stipendio che le commesse non hanno già assorbito. */}
                  {personale.lordo > 0 && <RigaCosto nome={t("Stipendi dipendenti")} importo={personale.residuo} />}
                  {fixedCosts.map((c) => <RigaCosto key={c.category} nome={c.category} importo={c.amount} />)}
                  <RigaCosto nome={t("Totale costi fissi")} importo={totalFixedCostsMonthly} forte />
                </ul>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {calcolabile
                    ? t("{fissi} di costi fissi ÷ {pct}% di margine = {pareggio} al mese. Il margine è quello delle commesse degli ultimi 24 mesi con i costi registrati.", {
                      fissi: formatCurrency(totalFixedCostsMonthly), pct: formatNumero(avgMarginPercent), pareggio: formatCurrency(breakEvenRevenue),
                    })
                    : t("Margine delle commesse degli ultimi 24 mesi con i costi registrati, IVA esclusa.")}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {t("Costi fissi")}: {t("gli stipendi dei dipendenti meno le ore già caricate sulle commesse, più le spese generali: ogni euro di personale conta una volta sola.")}
                  {personale.lordo > 0 && personale.quotaNelleCommesse > 0 && <>{" "}{t("{lordo} meno {quota} di ore già nei rapportini delle commesse (media 12 mesi): il personale pesa una volta sola.", {
                    lordo: formatCurrency(personale.lordo), quota: formatCurrency(personale.quotaNelleCommesse),
                  })}</>}
                  {personale.lordo > 0 && personale.vociEscluse > 0 && <>{" "}{t("Voci di personale dei costi fissi ({importo}) non sommate: gli stipendi vengono dall'anagrafica.", {
                    importo: formatCurrency(personale.vociEscluse),
                  })}</>}
                </p>
              </div>
              {loadingHist ? (
                <Skeleton className="h-24 w-full" />
              ) : erroreStorico ? (
                <p className="py-4 text-center text-muted-foreground">{t("Storico non disponibile: la lettura non è riuscita.")}</p>
              ) : historicalData.length === 0 ? (
                <p className="py-4 text-center text-muted-foreground">{t("Nessun dato storico disponibile.")}</p>
              ) : (
                <BarreConfronto
                  righe={[...historicalData].reverse().map((a) => ({
                    id: String(a.year),
                    nome: String(a.year),
                    valore: a.totalRevenue,
                    testo: formatEuroRiquadro(a.totalRevenue),
                    nota: a.breakEven === null
                      ? t("pareggio non calcolabile")
                      : a.reachedBreakEven
                        ? a.breakEvenMonthOfYear <= 12
                          ? t("pareggio {importo}, a {mese}", { importo: formatEuroRiquadro(a.breakEven), mese: nomeMese(a.breakEvenMonthOfYear) })
                          : t("pareggio {importo}", { importo: formatEuroRiquadro(a.breakEven) })
                        : t("sotto il pareggio di {importo}", { importo: formatEuroRiquadro(a.breakEven) }),
                    colore: a.breakEven === null ? "hsl(var(--chart-4))" : a.reachedBreakEven ? "var(--tinta)" : "hsl(var(--chart-5))",
                  }))}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </Pannello>
  );
}

function RigaCosto({ nome, importo, forte }: { nome: string; importo: number; forte?: boolean }) {
  return (
    <li className={cn("flex items-baseline justify-between gap-3 py-1.5", forte && "font-bold text-foreground")}>
      <span className={cn("min-w-0 truncate", !forte && "text-muted-foreground")}>{nome}</span>
      <span className="shrink-0 tabular-nums">{formatCurrency(importo)}</span>
    </li>
  );
}
