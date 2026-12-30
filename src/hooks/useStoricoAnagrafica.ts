import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";

type Pagina<T> = { data: T[] | null; error: unknown; count: number | null };

// Una risposta corta può dipendere dal limite del server. Per i saldi serve
// l'intero insieme autorizzato, senza ripetizioni o variazioni del conteggio.
async function tutteLeRighe<T extends { id: string | null }>(
  leggi: (da: number, a: number) => PromiseLike<Pagina<T>>,
  visti = new Set<string>(),
) {
  const righe: T[] = [];
  let totale: number | undefined;
  do {
    const { data, error, count } = await leggi(righe.length, righe.length + 499);
    if (error) throw error;
    if (!data || count == null || !Number.isSafeInteger(count) ||
        (totale !== undefined && count !== totale) || righe.length + data.length > count ||
        (!data.length && righe.length < count)) {
      throw new Error("Lettura incompleta");
    }
    totale = count;
    for (const riga of data) {
      if (!riga.id || visti.has(riga.id)) throw new Error("Identificativo mancante o ripetuto");
      visti.add(riga.id);
      righe.push(riga);
    }
  } while (righe.length < totale);
  return righe;
}

export function useStoricoAnagrafica(id: string | undefined) {
  const companyId = useEffectiveCompanyId();
  const documenti = useQuery({
    queryKey: [...queryKeys.documentiFiscali.list(companyId ?? undefined, { anagrafica_id: id }), "storico"],
    enabled: !!companyId && !!id,
    retry: false,
    queryFn: ({ signal }) => tutteLeRighe((da, a) => supabase
      .from("documenti_fiscali_elenco")
      .select("id,tipo,numero,data_emissione,totale_documento,stato,righe,ddt_fatturato", { count: "exact" })
      .eq("company_id", companyId!).eq("anagrafica_id", id!).is("deleted_at", null)
      .order("data_emissione", { ascending: false }).order("id", { ascending: false })
      .range(da, a).abortSignal(signal)),
  });
  const pronti = documenti.isSuccess && documenti.fetchStatus === "idle" && !documenti.isPlaceholderData;
  const ids = pronti ? documenti.data.map(d => d.id!) : [];
  const movimenti = useQuery({
    queryKey: ["movimenti-cassa", companyId, "anagrafica", id, ids],
    enabled: ids.length > 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const visti = new Set<string>();
      const righe = [];
      // Limita la lunghezza del filtro in URL anche per clienti con molti documenti.
      for (let i = 0; i < ids.length; i += 100) {
        const lotto = ids.slice(i, i + 100);
        const parte = await tutteLeRighe((da, a) => supabase
          .from("movimenti_cassa_native")
          .select("id,data_movimento,importo,metodo,riferimento", { count: "exact" })
          .eq("company_id", companyId!).in("documento_id", lotto)
          .order("data_movimento", { ascending: false }).order("id", { ascending: false })
          .range(da, a).abortSignal(signal), visti);
        for (const m of parte) {
          if (!Number.isFinite(m.importo)) throw new Error("Importo mancante");
          righe.push(m);
        }
      }
      return righe.sort((a, b) => b.data_movimento.localeCompare(a.data_movimento) || b.id.localeCompare(a.id));
    },
  });
  const completi = pronti && (!ids.length ||
    (movimenti.isSuccess && movimenti.fetchStatus === "idle" && !movimenti.isPlaceholderData));
  return {
    documenti: pronti ? documenti.data : undefined,
    movimenti: completi ? (ids.length ? movimenti.data : []) : undefined,
    errore: documenti.isError ? "documenti" : pronti && ids.length && movimenti.isError ? "movimenti" : null,
    riprova: () => documenti.isError ? documenti.refetch() : movimenti.refetch(),
  };
}
