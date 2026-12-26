import { Link } from "react-router-dom";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { Skeleton } from "@/components/ui/skeleton";
import { useRating } from "@/hooks/controlloGestione/useStatoPatrimoniale";
import { RatingGauge } from "@/components/controllo-gestione/ui/RatingGauge";
import { Risposta } from "@/components/controllo-gestione/ui/Risposta";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import {
  formatObiettivoIndicatore,
  formatValoreIndicatore,
  indicatoreCalcolabile,
  INDICATORI_RATING,
  type CodiceIndicatoreRating,
} from "@/lib/controlloGestione/indiciBanca";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/controllo-gestione/ui/stile";

interface TabRatingBancarioProps {
  anno: number;
}

// Il database fino alla migrazione 20281022104300 scriveva la differenza senza
// formattarla («differenza 1346331.55 €»): la si rende leggibile qui.
function motivoLeggibile(m: string): string {
  // Non intercettare i centesimi di un importo già italiano (…948,32 €).
  return m.replace(/(^|[^\d.,])(-?\d+(?:\.\d{1,2})?)\s*€/g, (_, prefix: string, n: string) =>
    `${prefix}${new Intl.NumberFormat(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true }).format(Number(n))} €`,
  );
}

export function TabRatingBancario({ anno }: TabRatingBancarioProps) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useRating(anno);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton className="h-[400px] rounded-xl lg:col-span-1" />
        <div className="space-y-3 lg:col-span-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }
  if (isError) return <ErrorBlock onRetry={() => refetch()} />;
  if (!data) return null;

  const attendibile = data.attendibile === true;
  const motivi = (data.motivi ?? []).map(motivoLeggibile);
  const annoInCorso = anno === new Date().getFullYear();

  return (
    <div className="space-y-4">
    <Risposta
      tono={!attendibile ? "manca" : data.score >= 60 ? "bene" : data.score >= 40 ? "attenzione" : "male"}
      frase={attendibile ? t("In classe {classe}, con {score} punti su 100.", { classe: data.classe, score: data.score }) : t("Non si può ancora dire: prima vanno sistemati i dati.")} />
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-1">
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <CardTitle className="py-1.5">{t("Rating bancario {anno}", { anno: String(data.anno ?? "") })}</CardTitle>
            <EsportaMenu anno={anno} sezioni={["rating"]} titolo="Rating bancario" />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Una stima interna di come una banca giudica l'azienda: 4 indicatori da 0 a 25 punti, per un totale su 100. Non è il rating ufficiale della banca né della Centrale Rischi.")}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          {/* Il quadrante solo per una valutazione validata: un AAA su dati
              non riconciliati non deve sembrare un giudizio vero. */}
          {attendibile ? (
            <RatingGauge score={data.score} classe={data.classe} />
          ) : (
            <div role="alert" className="w-full rounded-lg border bg-muted/40 p-3 text-sm [&_svg]:text-orange-600">
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" /> {t("Valutazione provvisoria · Non validato")}
              </p>
              <p className="mt-1">{t("Punteggio indicativo: {classe} con {score} punti su 100. Non usarlo con la banca finché i dati non sono a posto.", { classe: String(data.classe ?? ""), score: String(data.score ?? "") })}</p>
              {(motivi.length > 0 ? motivi : ["Verifica la completezza dei dati in «Controllo dei dati»."]).map((m) => (
                <p key={m} className="mt-2">{t(m)}</p>
              ))}
              <Link className="mt-3 inline-block font-medium underline" to="/azienda/controllo-gestione/health">
                {t("Apri controlli e riconciliazione")}
              </Link>
            </div>
          )}
          {annoInCorso && (
            <p className="text-center text-xs text-muted-foreground">
              {t("Anno in corso: utile e ammortamenti sono riportati all'anno intero.")}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="space-y-3 lg:col-span-2">
        <Card className="divide-y">
        {data.indicatori.map((ind) => {
          const meta = INDICATORI_RATING[ind.codice as CodiceIndicatoreRating];
          const calcolabile = indicatoreCalcolabile(ind);
          const tone =
            ind.punteggio >= 18 ? "text-emerald-700 dark:text-emerald-400" : ind.punteggio >= 12 ? "text-orange-700 dark:text-orange-400" : "text-destructive";
          return (
            <div key={ind.codice}>
              <CardContent className="flex flex-col gap-3 py-3 pt-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex-1 space-y-1">
                  <p className="text-sm font-semibold">{meta?.nome ?? ind.label}</p>
                  <p className="text-xs text-muted-foreground">{meta?.formula ?? ind.label}</p>
                  {meta && <p className="text-xs text-muted-foreground">{meta.spiegazione}</p>}
                  <p className="text-xs text-muted-foreground">{t("Punteggio pieno: {codice}", { codice: formatObiettivoIndicatore(ind.codice, ind.soglia_top) })}</p>
                </div>
                <div className="grid shrink-0 grid-cols-2 gap-4 sm:gap-6">
                  <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">{t("Valore")}</p>
                    <p className="text-base font-semibold tabular-nums">{formatValoreIndicatore(ind)}</p>
                    {!calcolabile && <p className="text-[10px] text-muted-foreground">{t("mancano i dati")}</p>}
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">{t("Punti")}</p>
                    <p className={cn("text-base font-semibold tabular-nums", tone)}>{t("{punteggio} su 25", { punteggio: String(ind.punteggio ?? "") })}</p>
                  </div>
                </div>
              </CardContent>
            </div>
          );
        })}
        </Card>
        <p className="px-1 text-xs text-muted-foreground">
          {t("Classi: AAA da 90 punti, AA da 80, A da 70, BBB da 55, BB da 40, B da 20, CCC sotto 20. Il Piano industriale proietta lo stesso rating sugli anni futuri.")}
        </p>
      </div>
    </div>
    </div>
  );
}

export default TabRatingBancario;
