/**
 * Quanti documenti restano da controllare PRIMA del periodo aperto (28/12/2026). «Fermi da oltre 7 giorni» guarda
 * dentro il periodo: chi apriva dicembre non vedeva i rapportini di ottobre, inseriti in ritardo e mai approvati.
 * Una lettura sola: il numero e la data del più vecchio. Se non riesce, il numero non si mostra: mai uno zero finto.
 */
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

export interface ArretratiControllo { quanti: number; dal: string; al: string }

type Esito = PromiseLike<{ data: Record<string, unknown>[] | null; count: number | null; error: unknown }>;
interface Q {
  select: (c: string, o: { count: "exact" }) => Q; eq: (c: string, v: string) => Q; is: (c: string, v: null) => Q; lt: (c: string, v: string) => Q;
  order: (c: string) => Q; limit: (n: number) => Q; abortSignal: (s: AbortSignal) => Q; then: Esito["then"];
}
const db = supabase as unknown as { from: (t: string) => Q };

/** La chiave comincia come quella dell'elenco: approvare o confermare aggiorna anche questo numero. */
export function useArretratiControllo(tipo: "rapportini" | "rendiconti", { companyId, primaDi, soloDi }: {
  companyId: string | null | undefined;
  /** Il primo giorno del periodo aperto; senza (tutti i periodi) non c'è un «prima». */
  primaDi: string | null | undefined;
  /** Chi vede solo i propri rapportini. */
  soloDi?: string | null;
}) {
  const rapportini = tipo === "rapportini";
  const giorno = rapportini ? "data_lavoro" : "data";
  return useQuery({
    queryKey: [rapportini ? "commesse-rapportini" : "rendiconti-azienda", companyId, "arretrati", primaDi ?? null, soloDi ?? null],
    enabled: !!companyId && !!primaDi,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<ArretratiControllo | null> => {
      // Le commesse nel cestino non si elencano: non si contano nemmeno.
      let q = db.from(rapportini ? "campo_rapportini" : "rendiconti_giornalieri").select(`${giorno}, order:orders!inner(deleted_at)`, { count: "exact" })
        .eq("company_id", companyId!).eq("stato", rapportini ? "inviato" : "bozza").is("order.deleted_at", null).lt(giorno, primaDi!);
      if (rapportini) q = q.is("annullato_at", null);
      if (soloDi) q = q.eq("user_id", soloDi);
      const { data, count, error } = await q.order(giorno).limit(1).abortSignal(signal);
      if (error) throw error;
      const dal = data?.[0]?.[giorno];
      if (!count || typeof dal !== "string") return null;
      return { quanti: count, dal, al: format(subDays(parseISO(primaDi!), 1), "yyyy-MM-dd") };
    },
  });
}
