/**
 * Il costo previsto di MOLTE commesse in una volta (07/12/2026): elenco commesse e riepilogo.
 *
 * Lo calcola il database, `costo_previsto_commesse(p_ids)` (migrazione 20290817100000), con lo
 * stesso conto di `economiaFasi` come lo usa la scheda commessa (`useCostoPrevistoCommessa`).
 * Dal browser le stesse cinque tabelle per 118 commesse prendevano 6-8 secondi l'una e andavano
 * in timeout; la funzione risponde in meno di un secondo per 289 commesse.
 *
 * Tornano solo le commesse che chi guarda vede e su cui ha il diritto sui costi.
 */
import { supabase } from "@/integrations/supabase/client";

const BLOCCO = 500;

export interface PrevistoCommessa {
  /** Costo previsto senza IVA (0 se la commessa non ha niente di previsto). */
  costo: number;
  /** Quante lavorazioni ha: senza, l'avanzamento 0% non vuol dire «fermo» ma «non pianificato». */
  lavorazioni: number;
  /** Alcune lavorazioni non hanno il previsto (o l'hanno a metà): il costo previsto è un minimo, non il totale. */
  parziale: boolean;
}

type RigaPrevisto = { order_id: string; costo_previsto: number | string | null; lavorazioni: number | null; parziale: boolean | null };

/** order_id → costo previsto, numero di lavorazioni e previsto parziale. */
export async function leggiCostoPrevistoCommesse(orderIds: ReadonlyArray<string>): Promise<Map<string, PrevistoCommessa>> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  const risultato = new Map<string, PrevistoCommessa>();
  for (let i = 0; i < ids.length; i += BLOCCO) {
    // La funzione non è ancora nei tipi generati.
    const { data, error } = await supabase.rpc("costo_previsto_commesse" as never, { p_ids: ids.slice(i, i + BLOCCO) } as never) as unknown as
      { data: RigaPrevisto[] | null; error: { message: string } | null };
    if (error) throw error;
    for (const r of data ?? []) {
      risultato.set(r.order_id, {
        costo: Number(r.costo_previsto) || 0,
        lavorazioni: Number(r.lavorazioni) || 0,
        parziale: !!r.parziale,
      });
    }
  }
  return risultato;
}
