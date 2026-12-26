/**
 * Il totale dei lavori nella testata dell'editor (22/12/2026): si apre e dice da cosa è fatto.
 * Prima era un riquadro verde che sembrava un bottone e non rispondeva al clic: chi voleva capire
 * il numero doveva salvare, uscire e cercare lo studio della variante.
 */
import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { dettaglioCosto } from "@/lib/planimetrie/costoProposta";
import { nomeNellaStanza } from "@/lib/planimetrie/primaEDopo";
import { useCostoProposta } from "@/lib/planimetrie/useCostoProposta";
import type { Planimetria } from "../../../../shared/planimetrie/modello.ts";
import type { PassaggioCosti } from "./InterventiGuidati";

const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
const delta = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(n);
/** Quante voci da completare si nominano nel riquadro: le altre si trovano nei lavori per ambiente. */
const NOMINATE = 4;

export function TotaleLavori({ documento, proposta, ambito, companyId, onLavori, costi }: {
  /** Com'era la pianta all'apertura dell'editor: serve per dire quanto è cambiato il totale. */
  documento: Planimetria;
  proposta: Planimetria;
  ambito: string;
  companyId: string;
  /** Apre i lavori stanza per stanza; manca a chi può solo guardare. */
  onLavori?: () => void;
  costi?: PassaggioCosti;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const dati = useCostoProposta(documento, proposta, ambito, companyId);
  const righe = dati?.righe;
  const dettaglio = useMemo(() => righe && aperto ? dettaglioCosto(righe) : null, [righe, aperto]);
  if (!dati) return null;
  const { costo } = dati;
  const vai = (dove: () => void) => { setAperto(false); dove(); };
  return <Popover open={aperto} onOpenChange={setAperto}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" size="sm" title={t("Apri il dettaglio: cosa comprende il totale e cosa manca")}
        className="gap-1.5 border-teal-200 bg-teal-50 font-normal text-teal-900 hover:bg-teal-100 hover:text-teal-900 dark:border-teal-900 dark:bg-teal-950/25 dark:text-teal-100 dark:hover:bg-teal-950/50 max-md:hidden">
        <span>{t("Lavori")} <strong className="font-semibold tabular-nums">{euro(costo.dopo)}</strong>
          {costo.daCompletare > 0 && <span className="max-xl:hidden"> · {t("{n} da completare", { n: costo.daCompletare })}</span>}</span>
        <ChevronDown className="opacity-60" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" aria-label={t("Totale dei lavori")} className="max-h-[70dvh] w-96 max-w-[calc(100vw-1rem)] space-y-2.5 overflow-y-auto p-3 text-sm">
      {dettaglio && <>
        <div>
          <p className="flex items-baseline justify-between gap-3 font-semibold"><span>{t("Totale dei lavori")}</span>
            <span className="text-base tabular-nums">{euro(costo.dopo)}</span></p>
          <p className="text-xs text-muted-foreground">
            {t(dettaglio.lavorazioni === 1 ? "{n} lavorazione" : "{n} lavorazioni", { n: dettaglio.lavorazioni })} · {t("IVA esclusa")}
            {costo.prima > 0 && costo.dopo !== costo.prima && <> {t("({delta} rispetto a prima)", { delta: delta(costo.dopo - costo.prima) })}</>}
          </p>
        </div>
        <ul className="divide-y border-y" aria-label={t("Lavori per fase")}>
          {dettaglio.fasi.map((f) => <li key={f.nome} className="flex items-baseline justify-between gap-3 py-1.5">
            <span className="min-w-0">{t(f.nome)}{f.daCompletare > 0 &&
              <span className="text-xs text-orange-800 dark:text-orange-300"> · {t("{n} da completare", { n: f.daCompletare })}</span>}</span>
            <span className="shrink-0 tabular-nums">{f.importo === null ? "—" : euro(f.importo)}</span>
          </li>)}
        </ul>
        {dettaglio.aParte !== null && <p className="text-xs text-muted-foreground">{t("Opere a parte, fuori dal totale: {importo}", { importo: euro(dettaglio.aParte) })}</p>}
        {dettaglio.mancanti.length > 0 && <div className="rounded-md bg-orange-50 p-2 text-xs text-orange-950 dark:bg-orange-950/30 dark:text-orange-100">
          <p className="font-medium">{t(dettaglio.mancanti.length === 1
            ? "1 lavoro non ha ancora un prezzo o una misura certa: il totale non lo comprende."
            : "{n} lavori non hanno ancora un prezzo o una misura certa: il totale non li comprende.", { n: dettaglio.mancanti.length })}</p>
          <ul className="mt-1 space-y-0.5">
            {dettaglio.mancanti.slice(0, NOMINATE).map((r) => <li key={r.id}>{nomeNellaStanza(r.descrizione, r.gruppo)}{r.gruppo ? ` · ${r.gruppo}` : ""} — {t(r.quantita === null ? "Da misurare" : "Da quotare")}</li>)}
            {dettaglio.mancanti.length > NOMINATE && <li>{t("e altri {n}", { n: dettaglio.mancanti.length - NOMINATE })}</li>}
          </ul>
        </div>}
        {dettaglio.indicative > 0 && <p className="text-xs text-muted-foreground">{t(dettaglio.indicative === 1
          ? "1 prezzo è indicativo: confermalo prima dell’offerta."
          : "{n} prezzi sono indicativi: confermali prima dell’offerta.", { n: dettaglio.indicative })}</p>}
        {(onLavori || costi) && <div className="flex flex-wrap gap-1.5">
          {onLavori && <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => vai(onLavori)}>{t("Lavori per ambiente")}</Button>}
          {costi && <Button type="button" size="sm" className="flex-1" disabled={!!costi.blocco} onClick={() => vai(() => costi.continua("studio"))}>
            {t("Salva e verifica i costi")} <ArrowRight aria-hidden="true" /></Button>}
        </div>}
        {costi?.blocco && <p role="status" className="text-xs text-muted-foreground">{t(costi.blocco)}</p>}
      </>}
    </PopoverContent>
  </Popover>;
}
