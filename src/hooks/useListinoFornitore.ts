/**
 * useListinoFornitore — lettura dei prezzi d'acquisto di un fornitore.
 *
 * Le voci arrivano dai listini attivi del fornitore, quelli in vigore e quelli
 * scaduti: un prezzo vecchio e' comunque un punto di partenza, e toglierlo
 * lascerebbe chi compra senza niente. Le voci dei listini scaduti portano con
 * se' `listinoScadutoIl`, cosi' chi le propone puo' dire che non sono
 * aggiornate; fra due voci uguali vince sempre quella in vigore.
 *
 * Restano fuori i listini non ancora in vigore: un accordo che parte il mese
 * prossimo non e' un prezzo vecchio, e' un prezzo che non vale ancora.
 *
 * La regola sta in `validitaListino`, la stessa che usa la scheda fornitore. La
 * lettura è completa o fallisce esplicitamente: mai scambiare un errore per un listino vuoto.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { preferisciVociInVigore, type VoceListinoFornitore } from "@/lib/listino/listinoFornitore";
import { statoListino } from "@/lib/listino/validitaListino";

type RispostaPagina<T> = { data: T[] | null; error: { message?: string } | null };
type QueryPagina<T> = PromiseLike<RispostaPagina<T>> & {
  range(from: number, to: number): QueryPagina<T>;
  abortSignal(signal: AbortSignal): QueryPagina<T>;
};

async function tutteLePagine<T>(crea: () => QueryPagina<T>, signal: AbortSignal): Promise<T[]> {
  const righe: T[] = [];
  for (let offset = 0; ; offset += 500) {
    signal.throwIfAborted();
    const { data, error } = await crea().range(offset, offset + 499).abortSignal(signal);
    if (error) throw new Error(error.message || "Listino non disponibile");
    signal.throwIfAborted();
    righe.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) return righe;
  }
}

export function useVociListinoFornitore(supplierId: string | null | undefined, dataFattura?: string) {
  const query = useQuery({
    queryKey: ["listino-fornitore-voci", supplierId, dataFattura],
    retry: false,
    queryFn: async ({ signal }): Promise<VoceListinoFornitore[]> => {
      if (!supplierId) return [];
      const listini = await tutteLePagine<{ id: string; valido_dal: string | null; valido_al: string | null; attivo: boolean }>(() => supabase
        .from("listini_fornitore")
        .select("id, valido_dal, valido_al, attivo")
        .eq("supplier_id", supplierId)
        .eq("attivo", true).order("id"), signal);
      const usabili = ((listini ?? []) as Array<{ id: string; valido_dal: string | null; valido_al: string | null; attivo: boolean }>)
        .map((l) => ({ id: l.id, stato: statoListino(l, dataFattura), scadutoIl: l.valido_al }))
        .filter((l) => l.stato === "in_vigore" || (!dataFattura && l.stato === "scaduto"));
      if (usabili.length === 0) return [];
      const scadenzaDi = new Map(usabili.map((l) => [l.id, l.stato === "scaduto" ? l.scadutoIl : null]));
      const voci: Array<VoceListinoFornitore & { listino_id: string }> = [];
      const ids = [...scadenzaDi.keys()];
      for (let offset = 0; offset < ids.length; offset += 100) {
        voci.push(...await tutteLePagine<VoceListinoFornitore & { listino_id: string }>(() => supabase
          .from("listino_fornitore_voci")
          .select("id, codice, descrizione, unita, prezzo, sconto_pct, listino_id")
          .in("listino_id", ids.slice(offset, offset + 100))
          .order("sort_order").order("id"), signal));
      }
      const conValidita = ((voci ?? []) as Array<VoceListinoFornitore & { listino_id: string }>)
        .map(({ listino_id, ...v }) => ({ ...v, listinoScadutoIl: scadenzaDi.get(listino_id) ?? null }));
      return preferisciVociInVigore(conValidita);
    },
    enabled: !!supplierId,
    staleTime: 60_000,
  });

  return { voci: query.isError ? [] : query.data ?? [], isLoading: query.isLoading, error: query.error, refetch: query.refetch };
}
