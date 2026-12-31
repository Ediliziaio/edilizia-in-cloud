import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { conScelte, incerta, normalizza, type creaRicerca, type EsitoRicerca } from "@/lib/guide/ricerca";

/** La stessa domanda sulle stesse guide non si chiede due volte: si ricordano le risposte finché la pagina è aperta. */
const ricordate = new Map<string, Promise<string[] | undefined>>();
const ATTESA = 800;
const CANDIDATE = 20;

async function chiedi(domanda: string, candidate: { id: string; titolo: string }[]): Promise<string[] | undefined> {
  const { data, error } = await supabase.functions.invoke<{ scelte: number[] | null }>("guida-scelta", {
    body: { domanda: domanda.slice(0, 300), titoli: candidate.map(g => g.titolo.slice(0, 200)) },
  });
  if (error || !Array.isArray(data?.scelte)) return;
  return data.scelte.flatMap((n): string[] => candidate[n] ? [candidate[n].id] : []);
}

/**
 * La ricerca risponde subito da sola. Se è incerta, un modello piccolo sceglie fra i titoli che ha già trovato e le
 * guide giuste passano davanti. Se non risponde, resta il risultato di prima: nessuno se ne accorge.
 */
export function useSceltaGuida(esito: EsitoRicerca | undefined, motore: ReturnType<typeof creaRicerca> | undefined, domanda: string) {
  const [arrivata, segna] = useState<{ domanda: string; motore: unknown; scelte: string[] }>();
  const candidate = useMemo(() => esito && motore && incerta(esito, domanda) ? motore.candidate(domanda, CANDIDATE) : [], [esito, motore, domanda]);
  useEffect(() => {
    if (candidate.length < 2) return;
    let vivo = true;
    // Si aspetta che chi scrive si fermi: ogni lettera in più non deve costare una chiamata.
    const timer = setTimeout(() => {
      const chiave = normalizza(domanda) + "|" + candidate.map(g => g.id).join();
      let risposta = ricordate.get(chiave);
      if (!risposta) {
        risposta = chiedi(domanda, candidate).catch((): undefined => undefined);
        ricordate.set(chiave, risposta);
        void risposta.then(s => { if (!s) ricordate.delete(chiave); });
      }
      void risposta.then(scelte => { if (vivo && scelte) segna({ domanda, motore, scelte }); });
    }, ATTESA);
    return () => { vivo = false; clearTimeout(timer); };
  }, [candidate, domanda, motore]);
  return useMemo(() => {
    if (!esito || !candidate.length || arrivata?.domanda !== domanda || arrivata.motore !== motore) return esito;
    return conScelte(esito, candidate.filter(g => arrivata.scelte.includes(g.id)).sort((a, b) => arrivata.scelte.indexOf(a.id) - arrivata.scelte.indexOf(b.id)));
  }, [esito, candidate, arrivata, domanda, motore]);
}
