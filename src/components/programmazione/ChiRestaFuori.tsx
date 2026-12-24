/**
 * Chi resta fuori da una copia (24/12/2026).
 *
 * Copiando un lavoro o una giornata su più giorni bastavano le ferie di una persona in uno solo per non scrivere niente,
 * e l'errore non diceva chi. Il server scrive tutto o niente: qui, quando rifiuta, si mostra chi e quando, e si può
 * proseguire con il resto. La stessa finestra per «ripeti nei giorni dopo», la giornata, la settimana e il giorno dopo.
 */
import { useRef, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { giornoBreve, type Giornata } from "@/lib/programmazione/giornata";
import { righeFerme, righeFuori, testoFuori, togliImpedimenti, type FuoriDallaCopia, type ModoCopia } from "@/lib/programmazione/copie";
import { problemiDelRifiuto, type NomeDi, type ProblemaGiornate } from "@/lib/programmazione/salvataggi";

/** Una riga per persona o scheda, coi suoi giorni; sotto, i giorni che restano com'erano. */
export function ElencoFuori({ fuori, restano = [], nomeDi }: { fuori: readonly FuoriDallaCopia[]; restano?: readonly ProblemaGiornate[]; nomeDi: NomeDi }) {
  const righe = righeFuori(fuori, nomeDi);
  const ferme = righeFerme(restano, nomeDi);
  return (
    <>
      {righe.length > 0 && (
        <ul aria-label="Chi resta fuori" className="max-h-[40vh] divide-y overflow-y-auto rounded-md border text-left text-sm">
          {righe.map((r) => (
            <li key={r.chiave} className="px-3 py-2">
              <span className="font-medium text-slate-900">{r.chi}</span> <span className="text-slate-600">{r.perche}</span>
              <span className="block text-xs text-slate-500">{r.giorni.map(giornoBreve).join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      {ferme.length > 0 && (
        <div className="rounded-md bg-orange-50 px-3 py-2 text-left text-xs text-orange-900">
          <p className="font-medium">Questi giorni restano come sono</p>
          <ul>{ferme.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
    </>
  );
}

/** Quello che si è scritto davvero. `null` se chi copiava ha annullato: allora non si è scritto niente. */
export interface EsitoCopia { giornate: Giornata[]; fuori: FuoriDallaCopia[]; restano: ProblemaGiornate[] }
type Versioni = Record<string, number>;
export interface OpzioniCopia extends ModoCopia {
  /** Com'erano i giorni di arrivo, quando la copia si somma a quello che c'è; senza, li sostituisce. */
  prima?: Record<string, Giornata>;
  /** Il pulsante che prosegue. */
  continua?: string;
}

/** Il server ricontrolla a ogni tentativo: tolto chi manca può emergere altro, ma non all'infinito. */
const TENTATIVI = 4;

/** `copia` salva e, se il server rifiuta, chiede se proseguire senza chi manca. `finestra` va messa nella pagina. */
export function useCopiaConEsclusi({ salva, nomeDi }: { salva: (giornate: Giornata[], versioni: Versioni) => Promise<unknown>; nomeDi: NomeDi }) {
  const [domanda, chiedi] = useState<{ fuori: FuoriDallaCopia[]; restano: ProblemaGiornate[]; continua: string } | null>(null);
  const risposta = useRef<((prosegui: boolean) => void) | null>(null);
  const rispondi = (prosegui: boolean) => { risposta.current?.(prosegui); risposta.current = null; chiedi(null); };

  const copia = async (giornate: Giornata[], versioni: Versioni, { prima = {}, continua = "Copia il resto", ...modo }: OpzioniCopia = {}): Promise<EsitoCopia | null> => {
    const esito: EsitoCopia = { giornate, fuori: [], restano: [] };
    for (let k = 1; ; k++) {
      try {
        await salva(esito.giornate, Object.fromEntries(esito.giornate.map((g) => [g.giorno, versioni[g.giorno] ?? 0])));
        return esito;
      } catch (e) {
        const problemi = k < TENTATIVI ? problemiDelRifiuto(e) : null;
        if (!problemi) throw e;
        const resto = togliImpedimenti(esito.giornate, prima, problemi, modo);
        esito.fuori.push(...resto.fuori);
        esito.restano.push(...resto.restano);
        if (!resto.giornate.length) throw new Error(`Nessuna giornata modificata. ${testoFuori(esito.fuori, esito.restano, nomeDi)}`, { cause: e });
        const prosegui = await new Promise<boolean>((ok) => { risposta.current = ok; chiedi({ fuori: [...esito.fuori], restano: [...esito.restano], continua }); });
        if (!prosegui) return null;
        esito.giornate = resto.giornate;
      }
    }
  };

  const finestra = (
    <AlertDialog open={!!domanda} onOpenChange={(aperta) => { if (!aperta) rispondi(false); }}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Chi resta fuori</AlertDialogTitle>
          <AlertDialogDescription>{domanda && !domanda.fuori.length ? "Gli altri giorni si possono scrivere." : "Nei giorni indicati arriva tutto tranne quello che vedi qui."} Finora non è stato scritto niente.</AlertDialogDescription>
        </AlertDialogHeader>
        {domanda && <ElencoFuori fuori={domanda.fuori} restano={domanda.restano} nomeDi={nomeDi} />}
        <AlertDialogFooter>
          <AlertDialogCancel>Annulla</AlertDialogCancel>
          <AlertDialogAction onClick={() => rispondi(true)}>{domanda?.continua ?? "Copia il resto"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { copia, finestra };
}
