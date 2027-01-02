import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { conAccesso, incerta, normalizza, proposte, voceGuida, type creaRicerca, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const ATTESA = 800;
/** Su 130 domande difficili di dettaglio la guida giusta c'era 109 volte con le 20 di prima, 125 con queste. Oltre non migliora. */
const CANDIDATE = 60;

async function chiedi(domanda: string, candidate: GuidaIndicizzata[]): Promise<string[] | undefined> {
  const { data, error } = await supabase.functions.invoke<{ scelte: number[] | null }>("guida-scelta", {
    body: { domanda: domanda.slice(0, 300), titoli: candidate.map(voceGuida) },
  });
  if (error || !Array.isArray(data?.scelte)) return;
  return data.scelte.flatMap((n): string[] => candidate[n] ? [candidate[n].id] : []);
}

/**
 * La ricerca risponde subito da sola. Se è incerta, un modello piccolo sceglie fra i titoli che ha già trovato e le
 * guide giuste passano davanti. Se non risponde, resta il risultato di prima: nessuno se ne accorge.
 */
export function useSceltaGuida(esito: EsitoRicerca | undefined, motore: ReturnType<typeof creaRicerca> | undefined, domanda: string, tutte?: GuidaIndicizzata[], ambito = "") {
  // Ogni cambio di profilo o archivio invalida anche le risposte ancora in volo.
  const sessione = useMemo(() => ({
    ambito, tutte, ricordate: new Map<string, Promise<string[] | undefined>>(),
  }), [ambito, tutte]);
  const { ricordate } = sessione;
  const [arrivata, segna] = useState<{ sessione: typeof sessione; chiave: string; scelte: string[] }>();
  // Conta cosa si chiede e cosa si è trovato, non l'oggetto: la pagina può ricreare motore e risultati a ogni disegno, e
  // confrontando quelli la risposta sembrava sempre vecchia e la richiesta ripartiva senza fine.
  const chiave = esito && motore && incerta(esito, domanda) ? JSON.stringify([domanda, proposte(esito).map(g => g.id)]) : "";
  const ultimo = useRef({ motore, tutte });
  useEffect(() => { ultimo.current = { motore, tutte }; }, [motore, tutte]);
  useEffect(() => {
    if (!chiave) return;
    let vivo = true;
    // Si aspetta che chi scrive si fermi: ogni lettera in più non deve costare una chiamata né il calcolo delle candidate.
    const timer = setTimeout(() => {
      const [testo] = JSON.parse(chiave) as [string];
      const candidate = ultimo.current.motore?.candidate(testo, CANDIDATE, ultimo.current.tutte) ?? [];
      if (candidate.length < 2) return;
      const memoria = normalizza(testo) + "|" + candidate.map(g => g.id).join();
      let risposta = ricordate.get(memoria);
      if (!risposta) {
        risposta = chiedi(testo, candidate).catch((): undefined => undefined);
        if (ricordate.size >= 32) ricordate.delete(ricordate.keys().next().value!);
        ricordate.set(memoria, risposta);
        void risposta.then(s => { if (!s && ricordate.get(memoria) === risposta) ricordate.delete(memoria); });
      }
      void risposta.then(scelte => { if (vivo && scelte) segna({ sessione, chiave, scelte }); });
    }, ATTESA);
    return () => { vivo = false; clearTimeout(timer); };
  }, [chiave, sessione, ricordate]);
  return useMemo(() => {
    if (!esito || !motore || !chiave || arrivata?.sessione !== sessione || arrivata.chiave !== chiave) return esito;
    // Si riprendono dal motore di adesso: una guida che non si può aprire, o non più, non compare.
    return conAccesso(esito, arrivata.scelte, motore.trova);
  }, [esito, motore, arrivata, chiave, sessione]);
}
