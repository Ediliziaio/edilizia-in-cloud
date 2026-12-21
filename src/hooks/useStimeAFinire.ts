import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
/**
 * Le stime «ancora da spendere» della previsione a fine lavori, salvate sulla commessa
 * (tabella `order_stime_a_finire`, migrazione 20291223100000_order_stime_a_finire).
 *
 * Una riga per stima, mai modificata: vale l'ultima per voce, le precedenti sono lo storico.
 * Togliere una stima vuol dire scriverne una con importo vuoto.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** La riga della tabella: non è ancora nei tipi generati (si toglie il cast dopo la rigenerazione). */
export interface RigaStimaAFinire {
  id?: string;
  voce: string;
  importo: number | string | null;
  creato_il: string;
}

export interface StimeAFinire {
  /** L'azienda della commessa: è quella che la regola di scrittura controlla. */
  companyId: string | null;
  /** L'ultima stima per voce; una stima tolta non c'è. */
  stime: Record<string, number>;
  /** Quando è stata scritta l'ultima stima di ogni voce (anche se tolta). */
  quando: Record<string, string>;
}

// order_stime_a_finire non è ancora in types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveStimeAFinire = (orderId: string | undefined) => ["order-stime-a-finire", orderId] as const;

/** Dalle righe (le più recenti prima) all'ultima stima di ogni voce. */
export function ultimeStime(righe: RigaStimaAFinire[]): Pick<StimeAFinire, "stime" | "quando"> {
  const stime: Record<string, number> = {}, quando: Record<string, string> = {};
  const ordinate = [...righe].sort((a, b) => (a.creato_il < b.creato_il ? 1 : a.creato_il > b.creato_il ? -1 : (b.id ?? "").localeCompare(a.id ?? "")));
  for (const r of ordinate) {
    if (r.voce in quando) continue;
    quando[r.voce] = r.creato_il;
    const n = r.importo == null ? null : Number(r.importo);
    if (n != null && Number.isFinite(n) && n >= 0) stime[r.voce] = n;
  }
  return { stime, quando };
}

export async function leggiStimeAFinire(orderId: string): Promise<StimeAFinire> {
  const [ordine, righe] = await Promise.all([
    supabase.from("orders").select("company_id").eq("id", orderId).maybeSingle(),
    loadCatalogPages<RigaStimaAFinire & { id: string }>((a,b) => db.from("order_stime_a_finire")
      .select("id, voce, importo, creato_il").eq("order_id", orderId).order("creato_il", { ascending: false })
      .order("id", {ascending:false}).range(a,b)),
  ]);
  if (ordine.error) throw ordine.error;

  return { companyId: (ordine.data as { company_id?: string } | null)?.company_id ?? null, ...ultimeStime(righe) };
}

export function useStimeAFinire(orderId: string | undefined, attivo = true) {
  return useQuery({
    queryKey: chiaveStimeAFinire(orderId),
    enabled: !!orderId && attivo,
    staleTime: 60_000,
    queryFn: () => leggiStimeAFinire(orderId!),
  });
}

/** Scrive una o più stime in un colpo. `importo: null` = stima tolta. */
export function useSalvaStimeAFinire(orderId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ companyId, stime }: { companyId: string; stime: Array<{ voce: string; importo: number | null }> }) => {
      if (!orderId) throw new Error("Commessa mancante");
      if (stime.length === 0) return;
      // Senza .select(): niente RETURNING, basta che la scrittura passi.
      const { error } = await db.from("order_stime_a_finire")
        .insert(stime.map((s) => ({ company_id: companyId, order_id: orderId, voce: s.voce, importo: s.importo })));
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: chiaveStimeAFinire(orderId) }),
  });
}
