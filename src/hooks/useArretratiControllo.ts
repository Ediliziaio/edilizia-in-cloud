/**
 * Quanti documenti restano da controllare PRIMA del periodo aperto (28/12/2026). «Fermi da oltre 7 giorni» guarda
 * dentro il periodo: chi apriva dicembre non vedeva i rapportini di ottobre, inseriti in ritardo e mai approvati.
 * Una lettura sola: il numero e la data del più vecchio. Se non riesce, il numero non si mostra: mai uno zero finto.
 */
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { ricontrolli, type CorrezioneRapportino } from "@/lib/orders/ricontrollo";

export interface ArretratiControllo { quanti: number; dal: string; al: string }

type Esito = PromiseLike<{ data: Record<string, unknown>[] | null; count: number | null; error: unknown }>;
const PAGINA = 1000;
/** In bozza, oppure confermato e poi corretto da un altro. */
const DA_CONFERMARE = "stato.eq.bozza,corretto_il.not.is.null";
interface Q {
  select: (c: string, o?: { count: "exact" }) => Q; range: (da: number, a: number) => Q; eq: (c: string, v: string) => Q; or: (f: string) => Q; is: (c: string, v: null) => Q; lt: (c: string, v: string) => Q;
  order: (c: string) => Q; limit: (n: number) => Q; abortSignal: (s: AbortSignal) => Q; then: Esito["then"];
}
const db = supabase as unknown as { from: (t: string) => Q };

/** I giorni dei rapportini già approvati e poi corretti da un altro: anche in un mese vecchio vanno riguardati. */
async function giorniDaRicontrollare(companyId: string, primaDi: string, soloDi: string | null | undefined, signal: AbortSignal): Promise<string[]> {
  const correzioni: Array<CorrezioneRapportino & { r: { id: string; data_lavoro: string; stato: string; approvato_da: string | null; approvato_at: string | null } }> = [];
  for (;;) {
    let q = db.from("rapportino_modifiche")
      .select("rapportino_id, fatta_da, fatta_da_nome, fatta_il, dopo, r:campo_rapportini!rapportino_modifiche_rapportino_id_fkey!inner(id, data_lavoro, stato, approvato_da, approvato_at, user_id, annullato_at, order:orders!inner(deleted_at))")
      .eq("company_id", companyId).eq("r.stato", "approvato").is("r.annullato_at", null).is("r.order.deleted_at", null).lt("r.data_lavoro", primaDi);
    if (soloDi) q = q.eq("r.user_id", soloDi);
    const { data, error } = await q.order("fatta_il").order("id").range(correzioni.length, correzioni.length + PAGINA - 1).abortSignal(signal);
    if (error) throw error;
    correzioni.push(...(data ?? []) as unknown as typeof correzioni);
    if ((data?.length ?? 0) < PAGINA) break;
  }
  const righe = new Map(correzioni.map((c) => [c.rapportino_id, c.r]));
  return [...ricontrolli([...righe.values()], correzioni).keys()].map((id) => righe.get(id)!.data_lavoro).sort();
}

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
        .eq("company_id", companyId!).or(rapportini ? "stato.eq.inviato" : DA_CONFERMARE).is("order.deleted_at", null).lt(giorno, primaDi!);
      if (rapportini) q = q.is("annullato_at", null);
      if (soloDi) q = q.eq("user_id", soloDi);
      const [{ data, count, error }, daRicontrollare] = await Promise.all([
        q.order(giorno).limit(1).abortSignal(signal),
        rapportini ? giorniDaRicontrollare(companyId!, primaDi!, soloDi, signal) : [],
      ]);
      if (error) throw error;
      const inAttesa = data?.[0]?.[giorno];
      const [dal] = [...(count && typeof inAttesa === "string" ? [inAttesa] : []), ...daRicontrollare.slice(0, 1)].sort();
      if (!dal) return null;
      return { quanti: (count ?? 0) + daRicontrollare.length, dal, al: format(subDays(parseISO(primaDi!), 1), "yyyy-MM-dd") };
    },
  });
}

export interface ArretratiDelMese { mese: string; rapportini: number; rendiconti: number }

/** I giorni dei documenti da controllare prima di una data: solo la data, a pagine di mille. */
async function giorniArretrati(tipo: "rapportini" | "rendiconti", companyId: string, primaDi: string, soloDi: string | null | undefined, signal: AbortSignal): Promise<string[]> {
  const rapportini = tipo === "rapportini", giorno = rapportini ? "data_lavoro" : "data";
  const giorni: string[] = [];
  for (;;) {
    let q = db.from(rapportini ? "campo_rapportini" : "rendiconti_giornalieri").select(`${giorno}, order:orders!inner(deleted_at)`)
      .eq("company_id", companyId).or(rapportini ? "stato.eq.inviato" : DA_CONFERMARE).is("order.deleted_at", null).lt(giorno, primaDi);
    if (rapportini) q = q.is("annullato_at", null);
    if (rapportini && soloDi) q = q.eq("user_id", soloDi);
    const { data, error } = await q.order(giorno).order("id").range(giorni.length, giorni.length + PAGINA - 1).abortSignal(signal);
    if (error) throw error;
    giorni.push(...(data ?? []).map((r) => String(r[giorno])));
    if ((data?.length ?? 0) < PAGINA) return giorni;
  }
}

/** Mese per mese, dal più recente. Si legge solo quando si apre il riquadro. */
export function useArretratiPerMese({ companyId, primaDi, soloDi, conRendiconti }: { companyId: string | null | undefined; primaDi: string; soloDi?: string | null; conRendiconti: boolean }) {
  return useQuery({
    queryKey: ["commesse-rapportini", companyId, "arretrati-mesi", primaDi, soloDi ?? null, conRendiconti],
    enabled: !!companyId,
    retry: false,
    queryFn: async ({ signal }): Promise<ArretratiDelMese[]> => {
      const [rapportini, rendiconti, daRicontrollare] = await Promise.all([
        giorniArretrati("rapportini", companyId!, primaDi, soloDi, signal),
        conRendiconti ? giorniArretrati("rendiconti", companyId!, primaDi, null, signal) : [],
        giorniDaRicontrollare(companyId!, primaDi, soloDi, signal),
      ]);
      const mesi = new Map<string, ArretratiDelMese>();
      const conta = (giorni: string[], cosa: "rapportini" | "rendiconti") => {
        for (const g of giorni) {
          const mese = g.slice(0, 7), m = mesi.get(mese) ?? { mese, rapportini: 0, rendiconti: 0 };
          m[cosa] += 1;
          mesi.set(mese, m);
        }
      };
      conta([...rapportini, ...daRicontrollare], "rapportini");
      conta(rendiconti, "rendiconti");
      return [...mesi.values()].sort((a, b) => b.mese.localeCompare(a.mese));
    },
  });
}
