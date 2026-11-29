/**
 * I prezzi che la ditta ha nel suo listino per le voci di una richiesta d'offerta (29/11/2026).
 *
 * Stessa strada del contratto (`affidamento_prezzi_proposti`, usata da AffidaContrattoDialog):
 * non se ne scrive una seconda. La funzione risponde con `origine`, e qui le due origini
 * restano separate, perché non valgono uguale:
 *   · `listino_ditta` — il prezzo che QUELLA ditta ci ha dato: si può precompilare;
 *   · tutto il resto (`costo_aziendale`…) — una stima nostra: si mostra per confronto, non
 *     riempie mai la casella dell'offerta e non fa mai sembrare quotata una voce che non lo è.
 * Le chiavi sono gli id delle righe della richiesta, non delle voci: chi legge non deve
 * rifare la traduzione.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface PrezziListinoDitta {
  listino: Map<string, number>;
  stima: Map<string, number>;
}

const vuoto: PrezziListinoDitta = { listino: new Map(), stima: new Map() };

export function useListinoDittaVoci(
  orderId: string,
  dittaId: string | undefined,
  righe: ReadonlyArray<{ id: string; ambito: string }>,
  attivo = true,
) {
  // Solo le righe collegate a una voce del computo: i lavori a corpo non stanno nel listino.
  const voci = righe.filter((r) => r.ambito.startsWith("v:")).map((r) => ({ riga: r.id, voce: r.ambito.slice(2) }));
  const chiave = voci.map((v) => v.voce).sort().join(",");
  const query = useQuery({
    queryKey: ["listino-ditta-richiesta", orderId, dittaId, chiave],
    enabled: attivo && !!dittaId && voci.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PrezziListinoDitta> => {
      const { data, error } = await (supabase.rpc as unknown as (
        nome: string, parametri: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: { message: string } | null }>)("affidamento_prezzi_proposti", {
        p_order: orderId, p_subappaltatore: dittaId, p_voci: voci.map((v) => ({ voce_id: v.voce })),
      });
      if (error) throw new Error(error.message);
      const perVoce = new Map((data as Array<{ voce_id: string; prezzo: number | null; origine: string }> ?? [])
        .map((r) => [r.voce_id, { prezzo: r.prezzo == null ? null : Number(r.prezzo), origine: r.origine }]));
      const esito: PrezziListinoDitta = { listino: new Map(), stima: new Map() };
      for (const { riga, voce } of voci) {
        const p = perVoce.get(voce);
        if (!p || p.prezzo == null || !(p.prezzo > 0)) continue;
        const prezzo = Math.round(p.prezzo * 100) / 100;
        (p.origine === "listino_ditta" ? esito.listino : esito.stima).set(riga, prezzo);
      }
      return esito;
    },
  });
  return { prezzi: query.data ?? vuoto, inCorso: query.isFetching, errore: query.isError, riprova: query.refetch };
}
