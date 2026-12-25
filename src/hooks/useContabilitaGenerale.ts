/**
 * Le letture della Contabilità generale (25/12/2026), in un posto solo: le usano la pagina e «Situazione».
 * Stessa chiave, quindi una lettura sola per tutte le sezioni.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiPianoDeiConti } from "@/lib/contabilita/leggiConti";
import type { Scrittura } from "@/lib/contabilita/libroGiornale";
import type { Traduttore } from "@/lib/campo/lingua/traduttore";

// Le tabelle sono nuove: i tipi generati non le conoscono ancora.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiave = (companyId: string | undefined, ...resto: unknown[]) => ["contabilita-generale", companyId, ...resto];

export function useConti(companyId: string | undefined) {
  return useQuery({
    queryKey: chiave(companyId, "conti"),
    enabled: !!companyId,
    queryFn: async () => {
      return await leggiPianoDeiConti(companyId!);
    },
  });
}

export function useScritture(companyId: string | undefined, anno: number) {
  return useQuery({
    queryKey: chiave(companyId, "scritture", anno),
    enabled: !!companyId,
    queryFn: async () => {
      // PostgREST restituisce al più mille righe per chiamata: un esercizio di un'impresa vera ne ha
      // migliaia, e giornale e bilancio senza le altre sarebbero sbagliati senza dirlo. Si legge a pagine
      // finché non finiscono, ripartendo dall'ultimo numero letto e non da «salta le prime N»: per
      // saltarle il database le ricalcolava tutte, righe comprese, e dalla quarta pagina superava il
      // tempo massimo, così l'esercizio più grande non si apriva. Il numero è unico nell'esercizio.
      const PAGINA = 1000;
      const tutte: Scrittura[] = [];
      for (;;) {
        let lettura = db
          .from("contabilita_scritture")
          .select("id, esercizio, numero, data_registrazione, causale, descrizione, documento_numero, documento_data, origine, origine_id, storno_di, revisione, a_mano, contabilita_righe(riga, conto_id, dare, avere, descrizione)")
          .eq("company_id", companyId)
          .eq("esercizio", anno);
        if (tutte.length > 0) lettura = lettura.lt("numero", tutte[tutte.length - 1].numero);
        const { data, error } = await lettura.order("numero", { ascending: false }).limit(PAGINA);
        if (error) throw error;
        tutte.push(...((data ?? []) as Scrittura[]));
        if ((data ?? []).length < PAGINA) break;
      }
      // Anche uno storno registrato nell'anno successivo rende l'originale già stornato.
      const { data: ids, error: erroreStorni } = await db.rpc("contabilita_storni_dell_esercizio", { p_company: companyId, p_anno: anno });
      if (erroreStorni) throw erroreStorni;
      const stornate = new Set<string>(Array.isArray(ids) ? ids : []);
      return tutte.map((s) => ({ ...s, stornata: stornate.has(s.id) }));
    },
  });
}

export interface StatoEsercizioRiga {
  anno: number; chiuso_il: string | null; stampato_fino_al: string | null; generato_il: string | null;
  stampe: Array<{ dal: string; al: string; scritture: number; il: string }>;
  /** L'esito dell'ultima generazione: avvisi (documenti da guardare) ed errori. */
  generato_esito?: { errore?: string; avvisi?: string[]; errori?: string[]; saltate_solo_testata?: number } | null;
}

export function useEsercizio(companyId: string | undefined, anno: number) {
  return useQuery({
    queryKey: chiave(companyId, "esercizio", anno),
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await db.from("contabilita_esercizi").select("anno, chiuso_il, stampato_fino_al, stampe, generato_il, generato_esito")
        .eq("company_id", companyId).eq("anno", anno).maybeSingle();
      if (error) throw error;
      return (data ?? null) as StatoEsercizioRiga | null;
    },
  });
}

/**
 * Un'azienda che inizia la partita doppia a metà vita non ha l'apertura: i saldi di banca, crediti e debiti
 * dell'anno prima non ci sono, e il bilancio mostra solo i flussi dell'anno senza dirlo.
 * Lo stesso vale se l'anno prima ha scritture ma non è mai stato chiuso: i saldi non sono stati riportati.
 */
export type MancanoSaldi = "anno_prima_aperto" | "nessun_anno_prima" | null;

/** I saldi iniziali ci sono: la riapertura della chiusura, quelli scritti col loro pulsante, o una scrittura a mano al 1° gennaio. */
export function haApertura(scritture: readonly Scrittura[], anno: number): boolean {
  const stornate = new Set(scritture.flatMap((s) => [...(s.storno_di ? [s.storno_di] : []), ...(s.stornata ? [s.id] : [])]));
  return scritture.some((s) => !s.storno_di && !stornate.has(s.id)
    && (s.origine === "apertura" || (s.origine === "manuale" && s.data_registrazione === `${anno}-01-01` && /^\s*apertura/i.test(s.causale))));
}

/** Quante scritture ha l'anno prima: decide se i saldi iniziali si riportano da soli o si scrivono a mano. */
export function useScrittureAnnoPrima(companyId: string | undefined, anno: number, serve: boolean) {
  return useQuery({
    queryKey: chiave(companyId, "scritture-anno-prima", anno),
    enabled: !!companyId && serve,
    queryFn: async () => {
      const { count, error } = await db.from("contabilita_scritture").select("id", { count: "exact", head: true })
        .eq("company_id", companyId).eq("esercizio", anno - 1);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useSaldiMancanti(companyId: string | undefined, anno: number, scritture: readonly Scrittura[]): MancanoSaldi {
  const manca = scritture.length > 0 && !haApertura(scritture, anno);
  const annoPrima = useScrittureAnnoPrima(companyId, anno, manca);
  if (!manca || annoPrima.data === undefined) return null;
  return annoPrima.data > 0 ? "anno_prima_aperto" : "nessun_anno_prima";
}

/** Lo stesso avviso a video e sul foglio stampato: un bilancio coi soli flussi dell'anno non è un bilancio completo. */
export function testoSaldiMancanti(quale: Exclude<MancanoSaldi, null>, anno: number, t: Traduttore): string {
  return quale === "anno_prima_aperto"
    ? t("Mancano i saldi iniziali del {anno}: l'esercizio {prima} non è ancora chiuso, quindi il bilancio mostra solo i movimenti del {anno}. I saldi si riportano da soli quando chiudi il {prima}.", { anno, prima: anno - 1 })
    : t("Manca l'apertura dell'esercizio: non ci sono scritture dell'anno prima, quindi i saldi iniziali di banca, crediti e debiti non sono in contabilità. Il bilancio mostra solo i movimenti del {anno}. Registra i saldi al 1° gennaio.", { anno });
}
