/**
 * L'economia (margine, costi, preventivo) di commesse PRECISE, per id.
 *
 * `v_ordine_marginalita` ricalcola tutte le commesse dell'azienda a ogni
 * lettura, anche con `.in("id", …)`: 3 s per Demo Azienda 2, e il Cruscotto
 * che la leggeva più volte insieme andava oltre gli 8 s del database
 * (14/11/2026). `economia_commesse(p_ids)` fa lo stesso conto, con gli stessi
 * diritti, sulle sole commesse chieste: stesse colonne della vista.
 */
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";

const BLOCCO = 100;

export const COLONNE_MARGINI_COMMESSE = "id, preventivo_totale, consuntivo, costo_provvigioni, margine, margine_perc";

export async function leggiEconomiaCommesse<T = Record<string, unknown>>(
  ids: ReadonlyArray<string>,
  { signal, companyId, colonne }: { signal?: AbortSignal; companyId?: string; colonne?: string } = {},
): Promise<T[]> {
  const unici = [...new Set(ids.filter(Boolean))];
  const righe: T[] = [];
  for (let i = 0; i < unici.length; i += BLOCCO) {
    signal?.throwIfAborted();
    let richiesta = supabase.rpc("economia_commesse", { p_ids: unici.slice(i, i + BLOCCO) });
    // Il tipo generato non descrive le colonne della vista privata restituita dalla RPC.
    if (companyId) richiesta = richiesta.filter("company_id", "eq", companyId);
    if (signal) richiesta = richiesta.abortSignal(signal);
    const { data, error } = await (colonne ? richiesta.select(colonne) : richiesta);
    signal?.throwIfAborted();
    if (error) throw error;
    righe.push(...((data ?? []) as T[]));
  }
  return righe;
}

interface SceltaCommesse {
  /** Le colonne che servono; senza, tutte quelle della vista. */
  colonne?: string;
  /** Solo le commesse create da questo momento in poi. */
  dal?: Date;
  /** `false` lascia fuori le commesse interne: hanno costi e nessun ricavo. */
  interne?: boolean;
  /** Solo queste commesse. */
  ids?: ReadonlyArray<string>;
  /** Solo le ultime N create, dalla più recente. Senza, tutte. */
  ultime?: number;
}

/**
 * L'economia delle commesse di UN'AZIENDA, cestino escluso, senza doverne sapere prima gli id.
 *
 * Stesse righe, stessi numeri e stessi permessi di `v_ordine_marginalita` filtrata per azienda: la vista però controlla
 * ogni volta le commesse di tutte le aziende (23/12/2026: circa 5 secondi, e una volta oltre gli 8 concessi, con la
 * pagina senza dati). `economia_commesse_azienda` sceglie prima le commesse e fa controlli e conti solo di quelle.
 *
 * Una lettura non riuscita è un errore, mai un elenco vuoto. Il conteggio esatto non si chiede: rifarebbe tutto il conto.
 * La colonna che mette in ordine si chiede sempre: da una funzione PostgREST restituisce le sole colonne chieste, e
 * ordinare per un'altra è un errore (42703).
 */
export async function leggiEconomiaAzienda<T = Record<string, unknown>>(
  companyId: string,
  { colonne = "*", dal, interne = true, ids, ultime }: SceltaCommesse = {},
): Promise<T[]> {
  const ordine = ultime === undefined ? "id" : "created_at";
  const chieste = colonne === "*" || colonne.split(",").some((c) => c.trim() === ordine) ? colonne : `${ordine}, ${colonne}`;
  const richiesta = () => supabase.rpc("economia_commesse_azienda", {
    p_company_id: companyId,
    ...(dal && { p_dal: dal.toISOString() }),
    ...(!interne && { p_interne: false }),
    ...(ids && { p_ids: [...new Set(ids)] }),
  }).select(chieste).returns<T[]>();
  if (ultime === undefined) return leggiTutteLeRighe((da, a) => richiesta().order(ordine).range(da, a));
  const { data, error } = await richiesta().order(ordine, { ascending: false }).limit(ultime);
  if (error) throw error;
  return data ?? [];
}
