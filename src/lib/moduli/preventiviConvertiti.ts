/**
 * I preventivi classici diventati un progetto di modulo (07/12/2026).
 *
 * Da WhatsApp (e dalla conversione «modello dedicato») un progetto Bagni, Ristrutturazione,
 * Clima… nasce da una bozza classica e ne tiene l'id in `origine_quote_id`. In Preventivi
 * comparivano tutti e due: il progetto del modulo e la bozza «Classico» da cui è nato.
 * Questo elenco serve a mostrare solo il progetto; se il progetto viene cancellato, la
 * bozza classica torna visibile.
 */
import { supabase } from "@/integrations/supabase/client";

export const TABELLE_PROGETTI_DA_PREVENTIVO = [
  "bgn_progetti", "clm_progetti", "ele_progetti", "idr_progetti", "pav_progetti", "pis_progetti", "rst_progetti",
] as const;

/** Il progetto di modulo nato da quel preventivo classico, se c'è: nell'elenco si vede lui. */
export async function progettoNatoDa(quoteId: string, companyId: string): Promise<string | null> {
  const esiti = await Promise.all(TABELLE_PROGETTI_DA_PREVENTIVO.map((t) => supabase.from(t).select("id")
    .eq("company_id", companyId).eq("origine_quote_id", quoteId).is("deleted_at", null).limit(1)));
  return esiti.flatMap((e) => (e.data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
}

type Lettore = (tabella: string) => PromiseLike<{ data: Array<{ origine_quote_id: string | null }> | null; error: unknown }>;

const lettoreDiSerie = (companyId: string): Lettore => (tabella) =>
  (supabase.from(tabella as never) as unknown as {
    select: (c: string) => { eq: (c: string, v: string) => { is: (c: string, v: null) => { not: (c: string, o: string, v: null) => { limit: (n: number) => PromiseLike<{ data: Array<{ origine_quote_id: string | null }> | null; error: unknown }> } } } };
  }).select("origine_quote_id").eq("company_id", companyId).is("deleted_at", null).not("origine_quote_id", "is", null).limit(1000);

/** Gli id dei preventivi classici già convertiti in un progetto di modulo ancora attivo. */
export async function preventiviConvertitiInModulo(companyId: string, leggi: Lettore = lettoreDiSerie(companyId)): Promise<Set<string>> {
  type Esito = { data: Array<{ origine_quote_id: string | null }> | null; error: unknown };
  const fallita: Esito = { data: null, error: true };
  const esiti = await Promise.all(TABELLE_PROGETTI_DA_PREVENTIVO.map(async (t): Promise<Esito> => {
    try { return await leggi(t); } catch { return fallita; }
  }));
  const ids = new Set<string>();
  // Una tabella che non risponde non nasconde niente: meglio un doppione che un preventivo sparito.
  for (const e of esiti) for (const r of e.error ? [] : e.data ?? []) if (r.origine_quote_id) ids.add(r.origine_quote_id);
  return ids;
}
