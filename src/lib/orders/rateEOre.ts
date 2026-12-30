import { supabase } from "@/integrations/supabase/client";

export type RataIncassata = { order_id: string; type: string; amount: number | string | null; paid_date: string };

/**
 * Le rate incassate dell'azienda da un certo giorno (compreso).
 *
 * Passa da una funzione del database: chieste come righe di `order_installments` collegate all'azienda, il database
 * controllava le rate di tutte le aziende, e le ricontrollava per ogni commessa (7 secondi su 185 rate). Chi può vedere
 * cosa lo decidono le stesse regole di prima. Arriva una risposta sola, che il tetto delle mille righe non taglia.
 */
export async function rateIncassateAzienda(companyId: string, dal: string): Promise<RataIncassata[]> {
  const { data, error } = await supabase.rpc("rate_incassate_azienda" as never, { p_company_id: companyId, p_dal: dal } as never);
  if (error) throw error;
  return (data ?? []) as unknown as RataIncassata[];
}

/**
 * Le ore lavorate su ogni commessa, già sommate. Le commesse senza ore visibili non compaiono.
 *
 * Una domanda per tutte: a gruppi di 50 la pagina Marginalità aspettava 2 secondi a gruppo, uno dopo l'altro.
 */
export async function oreCommesse(companyId: string, commesse: string[], signal?: AbortSignal): Promise<Map<string, number>> {
  if (commesse.length === 0) return new Map();
  signal?.throwIfAborted();
  const richiesta = supabase.rpc("ore_commesse" as never, { p_company_id: companyId, p_commesse: [...new Set(commesse)] } as never);
  const { data, error } = await (signal ? richiesta.abortSignal(signal) : richiesta);
  if (error) throw error;
  signal?.throwIfAborted();
  return new Map(Object.entries((data ?? {}) as unknown as Record<string, number | string>).map(([id, ore]) => [id, Number(ore)]));
}
