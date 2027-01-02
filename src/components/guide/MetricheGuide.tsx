import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { giudizioSullaDomanda, segnalaPasso } from "./domandeRegistrate";
import { nomi, useMetricheGuide, type creaMetricheGuide } from "./statisticheGuide";

export function RiepilogoGuide() {
  const misure = useMetricheGuide();
  return misure && <Riepilogo misure={misure} />;
}

function Riepilogo({ misure }: { misure: ReturnType<typeof creaMetricheGuide> }) {
  const { attivo, conteggi, tempoFeedback } = useSyncExternalStore(misure.osserva, misure.leggi, misure.leggi);
  const giudizi = (conteggi.utile ?? 0) + (conteggi.nonUtile ?? 0);
  return (
    <details className="mt-4 border-t pt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-medium">Statistiche di questa sessione</summary>
      <p className="my-2">Conteggi locali, fino alla ricarica o al cambio di account o azienda. Escludono testi e dati personali. A parte, le domande scritte nella ricerca arrivano a chi prepara le guide, con l’azienda ma senza il tuo nome: non scrivere dati personali. Se disattivi i conteggi, non arrivano più.</p>
      {attivo && <dl className="space-y-1">
        {Object.entries(nomi).map(([id, nome]) => (
          <div className="flex justify-between gap-2" key={id}><dt>{nome}</dt><dd>{conteggi[id as keyof typeof nomi] ?? 0}</dd></div>
        ))}
        {giudizi > 0 && <div className="flex justify-between"><dt>Tempo medio per dare un giudizio</dt><dd>{Math.round(tempoFeedback / giudizi / 1000)} s</dd></div>}
      </dl>}
      <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => misure.attiva(!attivo)}>
        {attivo ? "Disattiva e cancella i conteggi" : "Riattiva i conteggi"}
      </Button>
    </details>
  );
}

export function GiudizioGuida({ guida, assistenza, numeroPassi }: { numeroPassi?: number; /** La guida dell’archivio: il giudizio torna alla domanda che l’ha trovata. */ guida?: string; assistenza?: () => void }) {
  const misure = useMetricheGuide();
  const [inizio] = useState(() => performance.now());
  const [scelta, scegli] = useState<boolean>();
  const [numero, cambia] = useState(1);
  const [invio, stato] = useState<"pronto" | "invio" | "ok" | "errore">("pronto");
  const [id] = useState(() => crypto.randomUUID());
  function vota(utile: boolean) {
    if (scelta !== undefined) return;
    scegli(utile);
    misure?.registra(utile ? "utile" : "nonUtile", performance.now() - inizio);
    if (guida && misure?.leggi().attivo !== false) giudizioSullaDomanda(guida, utile, misure?.sessione());
  }
  if (scelta !== undefined) return (
    <div role="status" className="mt-2 text-xs">
      {scelta ? "Grazie per il giudizio." : "Dove ti sei fermato? Indica il passaggio e il messaggio che hai visto quando chiedi aiuto. Evita dati personali o bancari."}
      {!scelta && guida && !!numeroPassi && misure?.leggi().attivo !== false && (
        invio === "ok" ? <p>Grazie per la segnalazione.</p> : <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Passaggio poco chiaro" className="h-9 rounded border bg-background" disabled={invio==="invio"} value={numero} onChange={e=>cambia(Number(e.target.value))}>
            {Array.from({length:numeroPassi},(_,i)=><option key={i} value={i+1}>Passo {i+1}</option>)}
          </select>
          <Button type="button" size="sm" variant="outline" disabled={invio==="invio"} onClick={()=>{
            stato("invio");
            void segnalaPasso(guida, numero, id).then(()=>stato("ok"),()=>stato("errore"));
          }}>Segnala passaggio</Button>
          {invio==="errore" && <span>Invio fallito. Riprova.</span>}
        </div>
      )}
      {!scelta && assistenza && <Button type="button" size="sm" variant="link" className="px-1" onClick={assistenza}>Apri assistenza</Button>}
    </div>
  );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1 text-xs" role="group" aria-label="Valuta la guida">
      Sei riuscito a completare l’operazione?
      <Button type="button" size="sm" variant="outline" onClick={() => vota(true)}>Sì</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => vota(false)}>No</Button>
    </div>
  );
}
