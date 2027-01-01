import { useDebounce } from "@/hooks/useDebounce";
import {conDescrizioniFv, descrizioneClienteFv} from "../../../supabase/functions/_shared/fvListino";
import {prezziListinoFv} from "./prezziListino";
import { invalidaElencoPreventiviFv } from "./elencoPreventivi";
/**
 * React Query hooks per il modulo Fotovoltaico.
 * Tutte le query passano per Supabase con RLS company-scoped.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { campiDaAggiornare } from "@/lib/fotovoltaico/campiAggiornamento";
import { supabase } from "@/integrations/supabase/client";
import { CAMPI_IMMAGINE_FOTOVOLTAICO, normalizzaImmaginiModello } from "@/lib/storage/immaginiModelloPdf";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { termineDiRicerca } from "@/lib/ricercaPostgrest";
import type {
  FvProgetto,
  FvComponente,
  FvManodopera,
  FvServizio,
  FvIncentivoCatalogo,
  FvParametroCalcolo,
  FvProfiloAutoconsumo,
  FvPannelloLayout,
} from "./tipi";

const QK = {
  progetti: (companyId?: string | null) => ["fv", "progetti", companyId ?? "no-company"] as const,
  progetto: (companyId: string | null | undefined, id: string) => ["fv", "progetto", companyId ?? "no-company", id] as const,
  componenti: (companyId: string | null | undefined, progettoId: string) => ["fv", "componenti", companyId ?? "no-company", progettoId] as const,
  manodopera: (companyId: string | null | undefined, progettoId: string) => ["fv", "manodopera", companyId ?? "no-company", progettoId] as const,
  servizi: (companyId: string | null | undefined, progettoId: string) => ["fv", "servizi", companyId ?? "no-company", progettoId] as const,
  pannelli: (companyId: string | null | undefined, progettoId: string) => ["fv", "pannelli", companyId ?? "no-company", progettoId] as const,
  calcolo: (companyId: string | null | undefined, progettoId: string) => ["fv", "calcolo", companyId ?? "no-company", progettoId] as const,
  incentiviCatalogo: ["fv", "incentivi-catalogo"] as const,
  parametriCalcolo: ["fv", "parametri-calcolo"] as const,
  profiliAutoconsumo: ["fv", "profili-autoconsumo"] as const,
  templatePdf: (companyId?: string | null) => ["fv", "template-pdf", companyId ?? "no-company"] as const,
  statsAzienda: (companyId?: string | null) => ["fv", "stats-azienda", companyId ?? "no-company"] as const,
  servizioCatalogo: (companyId?: string | null) => ["fv", "servizi-catalogo", companyId ?? "no-company"] as const,
  articoli: (companyId: string | null | undefined, categoria?: string) => ["fv", "articoli", companyId ?? "no-company", categoria ?? "all"] as const,
  tabelleFinanziamento: (companyId: string | null | undefined, importoTarget?: number) => ["fv", "tabelle-finanziamento", companyId ?? "no-company", importoTarget ?? "all"] as const,
  lookupRata: (companyId: string | null | undefined, tabellaId: string | null, importo: number | null, durataMesi: number | null) => ["fv", "lookup-rata", companyId ?? "no-company", tabellaId, importo, durataMesi] as const,
  topFinanziamenti: (companyId: string | null | undefined, importo: number | null, durataMesi: number | null) => ["fv", "top-finanziamenti", companyId ?? "no-company", importo, durataMesi] as const,
  tariffe: (companyId?: string | null) => ["fv", "tariffe-aziendali", companyId ?? "no-company"] as const,
};

// ─── Lista progetti ─────────────────────────────────────────────────────────
export function useProgetti() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.progetti(companyId),
    enabled: Boolean(companyId),
    queryFn: async (): Promise<Array<FvProgetto & { cliente_nome: string | null }>> => {
      const { data, error } = await supabase
        .from("v_fv_progetti_dashboard")
        .select("*")
        .eq("company_id", companyId as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function useProgetto(id: string | undefined, seguiFirma = false) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.progetto(companyId, id ?? ""),
    enabled: Boolean(id && companyId),
    refetchOnWindowFocus: seguiFirma ? "always" : undefined,
    refetchInterval: ({ state }) => seguiFirma && state.data?.stato === "emesso" ? 15_000 : false,
    queryFn: async (): Promise<FvProgetto | null> => {
      if (!id) return null;
      const { data, error } = await supabase
        .from("fv_progetti")
        // Join al contatto CRM: fallback per ripristinare i recapiti dei progetti
        // creati prima dello snapshot cliente (colonne cliente_* sul progetto).
        .select("*, cliente:marketing_contacts(first_name,last_name,email,phone)" as never)
        .eq("id", id)
        .eq("company_id", companyId as string)
        .maybeSingle();
      if (error) throw error;
      return data as never;
    },
  });
}

export function useCreaProgetto() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: {
      titolo: string;
      archetipo: FvProgetto["archetipo"];
      indirizzo: string;
      cliente_id?: string | null;
      prima_casa?: boolean;
    }): Promise<FvProgetto> => {
      if (!companyId) throw new Error("Azienda non disponibile");

      // Genera numero progressivo lato DB
      const { data: numero } = await supabase.rpc(
        "fv_genera_numero_progetto" as never,
        { p_company_id: companyId } as never
      );

      const { data, error } = await supabase
        .from("fv_progetti")
        .insert({
          company_id: companyId,
          numero: numero as string,
          titolo: input.titolo,
          archetipo: input.archetipo,
          indirizzo: input.indirizzo,
          cliente_id: input.cliente_id ?? null,
          prima_casa: input.prima_casa ?? null,
          stato: "bozza",
        } as never)
        .select()
        .single();
      if (error) throw error;
      return data as never;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.progetti(companyId) });
      invalidaElencoPreventiviFv(qc, companyId);
    },
  });
}

export function useAggiornaProgetto(options?: { onVersion?: (id: string, updatedAt: string) => void }) {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: { id: string; patch: Partial<FvProgetto>; versioneAttesa?: string }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      // 13/7: rimosso .eq("company_id", companyId) — l'isolamento azienda lo
      // garantisce già la RLS (company_id = get_effective_company_id()). Il
      // filtro client usava useEffectiveCompanyId che durante boot/switch può
      // divergere per un istante dal server → update su 0 righe → toast
      // intermittente "Progetto non trovato o non modificabile".
      const modifica = supabase.from("fv_progetti").update(input.patch as never).eq("id", input.id);
      if (input.versioneAttesa) modifica.eq("updated_at", input.versioneAttesa);
      const { data, error } = await modifica
        .select("id, updated_at")
        .maybeSingle();
      if (error) throw error;
      if (!data && input.versioneAttesa) throw new Error("Il preventivo è cambiato altrove. Ricarica la bozza prima del calcolo.");
      if (!data) throw new Error("Progetto non trovato o non modificabile");
      return data as { id: string; updated_at: string };
    },
    onSuccess: (saved, vars) => {
      if (saved?.updated_at) options?.onVersion?.(saved.id, saved.updated_at);
      qc.invalidateQueries({ queryKey: QK.progetto(companyId, vars.id) });
      qc.invalidateQueries({ queryKey: QK.progetti(companyId) });
      invalidaElencoPreventiviFv(qc, companyId);
    },
  });
}

/**
 * Duplica un progetto, anche emesso o firmato, come nuova bozza: numero nuovo e le stesse righe.
 * Come revisione resta legata all'originale (versione + 1): una sola commessa per tutte le versioni.
 * Altrimenti è un preventivo nuovo, slegato: anche per un altro cliente. Restituisce l'id della copia.
 */
export async function duplicaProgettoFv(id: string, opzioni: { comeRevisione: boolean }): Promise<string> {
  let { data, error } = await supabase.rpc("fv_duplica_progetto" as never,
    // La revisione è il comportamento di partenza: così vale anche prima dell'aggiornamento del database.
    (opzioni.comeRevisione ? { p_progetto_id: id } : { p_progetto_id: id, p_come_revisione: false }) as never);
  // Database non ancora aggiornato (la funzione non conosce la scelta): si duplica come prima.
  if (error?.code === "PGRST202" && !opzioni.comeRevisione) {
    ({ data, error } = await supabase.rpc("fv_duplica_progetto" as never, { p_progetto_id: id } as never));
  }
  if (error) throw error;
  if (!data) throw new Error("La copia non è stata creata");
  return String(data);
}

export function useDuplicaProgetto() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: (id: string) => duplicaProgettoFv(id, { comeRevisione: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.progetti(companyId) });
    },
  });
}

export function useEliminaProgetto() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await supabase
        .from("fv_progetti")
        // Anche lo stato: pagina di dettaglio e wizard guardano quello, e un
        // preventivo emesso annullato mostrava ancora «Modifica» e «Richiedi firma».
        .update({ annullato: true, annullato_il: new Date().toISOString(), stato: "annullato" } as never)
        .eq("id", id)
        .eq("company_id", companyId)
        .neq("stato", "firmato")
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Progetto non trovato o non annullabile");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.progetti(companyId) });
    },
  });
}

// ─── Componenti, manodopera, servizi ────────────────────────────────────────
export function useComponentiProgetto(progettoId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.componenti(companyId, progettoId ?? ""),
    enabled: Boolean(progettoId && companyId),
    queryFn: async (): Promise<FvComponente[]> => {
      if (!progettoId) return [];
      const { data, error } = await supabase
        .from("fv_componenti_progetto")
        .select("*")
        .eq("progetto_id", progettoId)
        .order("ordinamento");
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function useManodoperaProgetto(progettoId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.manodopera(companyId, progettoId ?? ""),
    enabled: Boolean(progettoId && companyId),
    queryFn: async (): Promise<FvManodopera[]> => {
      if (!progettoId) return [];
      const { data, error } = await supabase
        .from("fv_manodopera_progetto")
        .select("*")
        .eq("progetto_id", progettoId)
        .order("ordinamento");
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function useServiziProgetto(progettoId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.servizi(companyId, progettoId ?? ""),
    enabled: Boolean(progettoId && companyId),
    queryFn: async (): Promise<FvServizio[]> => {
      if (!progettoId) return [];
      const { data, error } = await supabase
        .from("fv_servizi_progetto")
        .select("*")
        .eq("progetto_id", progettoId)
        .order("ordinamento");
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function usePannelliProgetto(progettoId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.pannelli(companyId, progettoId ?? ""),
    enabled: Boolean(progettoId && companyId),
    queryFn: async (): Promise<FvPannelloLayout[]> => {
      if (!progettoId) return [];
      const { data, error } = await supabase
        .from("fv_pannelli_layout")
        .select("*")
        .eq("progetto_id", progettoId)
        .eq("attivo", true);
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

// ─── Cataloghi globali ──────────────────────────────────────────────────────
// Tutti i cataloghi statici hanno staleTime 24h: cambiano raramente (incentivi
// 2026, parametri economici), evita refetch ad ogni mount/navigazione.
const STATIC_STALE_TIME = 24 * 60 * 60 * 1000; // 24h

export function useIncentiviCatalogo(soloAttivi = true) {
  return useQuery({
    queryKey: [...QK.incentiviCatalogo, soloAttivi],
    staleTime: STATIC_STALE_TIME,
    queryFn: async (): Promise<FvIncentivoCatalogo[]> => {
      let q = supabase
        .from("fv_incentivi_catalogo")
        .select("*")
        .order("ordinamento");
      if (soloAttivi) q = q.eq("attivo", true);
      const { data, error } = await q;
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function useParametriCalcolo() {
  return useQuery({
    queryKey: QK.parametriCalcolo,
    staleTime: STATIC_STALE_TIME,
    queryFn: async (): Promise<FvParametroCalcolo[]> => {
      const { data, error } = await supabase
        .from("fv_parametri_calcolo")
        .select("*");
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

export function useProfiliAutoconsumo() {
  return useQuery({
    queryKey: QK.profiliAutoconsumo,
    staleTime: STATIC_STALE_TIME,
    queryFn: async (): Promise<FvProfiloAutoconsumo[]> => {
      const { data, error } = await supabase
        .from("fv_profili_autoconsumo")
        .select("*")
        .eq("attivo", true)
        .order("ordinamento");
      if (error) throw error;
      return (data as never) ?? [];
    },
  });
}

// ─── Stats azienda dashboard ────────────────────────────────────────────────
export function useStatsAzienda() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.statsAzienda(companyId),
    enabled: Boolean(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_fv_stats_azienda")
        .select("*")
        .eq("company_id", companyId as string)
        .maybeSingle();
      if (error && error.code !== "PGRST116") throw error;
      return (data as Record<string, unknown> | null) ?? null;
    },
  });
}

// ─── Articoli listino con categoria_fv ──────────────────────────────────────
// Cache 1h: il listino può cambiare ma non spesso, evita refetch inutili.
export function useArticoliFv(categoria?: string) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.articoli(companyId, categoria),
    enabled: Boolean(companyId),
    staleTime: 0,
    queryFn: async () => {
      let q = supabase
        .from("articoli_native")
        .select("*")
        .eq("company_id", companyId as string)
        .not("categoria_fv", "is", null)
        .eq("attivo", true)
        .order("descrizione");
      if (categoria) q = q.eq("categoria_fv", categoria);
      const { data, error } = await q;
      if (error) throw error;
      return conDescrizioniFv(supabase, companyId as string, data ?? []);
    },
  });
}

// ─── Catalogo Componenti FV (articoli_native con categoria_fv) ────────────────
// Sorgente della Fase 5 del wizard. Gestito dalla pagina "Componenti FV", che
// permette di crearli anche partendo dai prodotti del listino (article_families).
export interface ArticoloFv {
  id: string;
  codice: string | null;
  descrizione: string;
  categoria_fv: string | null;
  prezzo_vendita: number | null;
  prezzo_acquisto: number | null;
  potenza_w: number | null;
  potenza_kw: number | null;
  capacita_kwh: number | null;
  /** Misure del pannello in millimetri (scheda tecnica): servono al piano di posa sul tetto. */
  lunghezza_mm: number | null;
  larghezza_mm: number | null;
  garanzia_anni: number | null;
  efficienza_pct: number | null;
  marca_fv: string | null;
  modello_fv: string | null;
  unita_misura: string | null;
  immagine_url: string | null;
  attivo: boolean;
  /** Provenienza dal listino (article_families): valorizzato per i componenti
   *  proiettati/sincronizzati dal trigger fv_sync_listino_macro. */
  listino_family_id: string | null;
}

const FV_CAT_COLS =
  "id, codice, descrizione, categoria_fv, prezzo_vendita, prezzo_acquisto, potenza_w, potenza_kw, capacita_kwh, lunghezza_mm, larghezza_mm, garanzia_anni, efficienza_pct, marca_fv, modello_fv, unita_misura, immagine_url, attivo, listino_family_id";

// Lista COMPLETA dei componenti FV (inclusi i disattivati) per la gestione.
export function useArticoliFvCatalogo() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fv", "articoli-fv-catalogo", companyId ?? "no-company"] as const,
    enabled: Boolean(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("articoli_native")
        .select(FV_CAT_COLS)
        .eq("company_id", companyId as string)
        .not("categoria_fv", "is", null)
        .order("categoria_fv")
        .order("descrizione");
      if (error) throw error;
      return (data as unknown as ArticoloFv[]) ?? [];
    },
  });
}

// Prodotti del listino (article_families) per il "precompila dal listino".
export interface ListinoOpzioneFv {
  codice?: string | null;
  testoPdf?: string | null;
  unita?:string|null;
  id: string;
  nome: string | null;
  descrizione: string | null;
  prezzo: number | null;
  /** Prezzo base d'acquisto (per il margine dei "Prodotti extra" wizard). */
  prezzo_acquisto: number | null;
}
export function useListinoPerFv(testo?: string) {
  const search = useDebounce(testo);
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fv", "listino-per-fv", companyId ?? "no-company", search?.trim() ?? ""] as const,
    enabled: Boolean(companyId),
    queryFn: async () => {
      let q = supabase
        .from("article_families")
        .select("id, nome, codice, custom_field_values, descrizione, unit_of_measure, prezzo_base_vendita, prezzo_base_acquisto, prezzo_base_mode, sconto_fornitore_1, sconto_fornitore_2, markup_tipo, markup_valore")
        .eq("company_id", companyId as string)
        .eq("attivo", true)
        // Il cestino del listino usa deleted_at: i prodotti eliminati non si propongono.
        .is("deleted_at", null)
        .order("nome")
        .limit(40);
      // Virgole e parentesi nel testo spezzavano il filtro .or(): errore 400 ed elenco vuoto.
      const term = termineDiRicerca(search);
      if (term) q = q.or(`nome.ilike.%${term}%,codice.ilike.%${term}%,descrizione.ilike.%${term}%`);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id,
        nome: r.nome,
        descrizione: r.descrizione,
        codice: r.codice,
        testoPdf: descrizioneClienteFv(r),
        unita: r.unit_of_measure,
        ...prezziListinoFv(r),
      })) as ListinoOpzioneFv[];
    },
  });
}

export interface ArticoloFvInput {
  id?: string;
  codice?: string | null;
  descrizione: string;
  categoria_fv: string;
  prezzo_vendita?: number | null;
  prezzo_acquisto?: number | null;
  potenza_w?: number | null;
  potenza_kw?: number | null;
  capacita_kwh?: number | null;
  lunghezza_mm?: number | null;
  larghezza_mm?: number | null;
  garanzia_anni?: number | null;
  efficienza_pct?: number | null;
  marca_fv?: string | null;
  modello_fv?: string | null;
  unita_misura?: string | null;
  immagine_url?: string | null;
}

// Crea o aggiorna un componente FV. NB: prezzo_vendita è NOT NULL → mai null (0 di default).
export function useUpsertArticoloFv() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ArticoloFvInput) => {
      if (!companyId) throw new Error("Azienda non identificata");
      const payload = {
        company_id: companyId,
        codice: input.codice ?? null,
        descrizione: input.descrizione,
        categoria_fv: input.categoria_fv,
        prezzo_vendita: input.prezzo_vendita ?? 0,
        prezzo_acquisto: input.prezzo_acquisto ?? null,
        potenza_w: input.potenza_w ?? null,
        potenza_kw: input.potenza_kw ?? null,
        capacita_kwh: input.capacita_kwh ?? null,
        lunghezza_mm: input.lunghezza_mm ?? null,
        larghezza_mm: input.larghezza_mm ?? null,
        garanzia_anni: input.garanzia_anni ?? null,
        efficienza_pct: input.efficienza_pct ?? null,
        marca_fv: input.marca_fv ?? null,
        modello_fv: input.modello_fv ?? null,
        unita_misura: input.unita_misura ?? "pz",
        immagine_url: input.immagine_url ?? null,
        attivo: true,
      };
      if (input.id) {
        // In modifica si scrivono SOLO i campi che il chiamante ha passato.
        // Prima il payload completo metteva a null tutto ciò che la schermata
        // non gestisce: salvare il prezzo di vendita di un inverter cancellava
        // il suo prezzo di acquisto (e garanzia, efficienza, unità di misura).
        const soloPassati = campiDaAggiornare(payload, input as unknown as Record<string, unknown>);
        const { error } = await supabase
          .from("articoli_native")
          .update(soloPassati as never)
          .eq("id", input.id)
          .eq("company_id", companyId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("articoli_native").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      // prefix-match: invalida catalogo + tutti i picker Fase 5 (per categoria)
      qc.invalidateQueries({ queryKey: ["fv", "articoli-fv-catalogo"] });
      qc.invalidateQueries({ queryKey: ["fv", "articoli"] });
    },
  });
}

export function useToggleArticoloFv() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, attivo }: { id: string; attivo: boolean }) => {
      if (!companyId) throw new Error("Azienda non identificata");
      const { error } = await supabase
        .from("articoli_native")
        .update({ attivo })
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fv", "articoli-fv-catalogo"] });
      qc.invalidateQueries({ queryKey: ["fv", "articoli"] });
    },
  });
}

// ─── Finanziarie + tabelle finanziamento + lookup rata ────────────────────
// Tabelle del modulo Finanziamenti EiC (eic_finanziarie + eic_tabelle_*)
// integrate nel wizard FV step 6 per offrire rata REALE invece di estimate.

export interface FvFinanziaria {
  id: string;
  nome: string;
  ragione_sociale: string | null;
  logo_url: string | null;
  attiva: boolean;
}

export interface FvTabellaFinanziamento {
  id: string;
  finanziaria_id: string;
  finanziaria_nome: string | null;
  nome_prodotto: string;
  codice_condizione: string | null;
  tan_base: number | null;
  importo_min: number;
  importo_max: number;
  durate_disponibili: number[];
  righe_count: number;
  attiva: boolean;
  data_decorrenza: string | null;
  data_scadenza: string | null;
}

export interface FvRigaFinanziamento {
  id: string;
  tabella_id: string;
  importo_erogato: number;
  durata_mesi: number;
  numero_rate: number;
  importo_rata: number;
  tan: number;
  taeg: number;
  importo_totale_dovuto: number;
  spese_istruttoria: number | null;
  spese_incasso_rata: number | null;
  interessi_cliente: number | null;
}

/**
 * Lista tutte le tabelle di finanziamento attive dell'azienda compatibili
 * con il modulo FV (qualsiasi vertical — un finanziamento generico vale
 * anche per FV). Restituisce tabelle + nome finanziaria pre-joined.
 */
export function useTabelleFinanziamentoFv(importoTarget?: number) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.tabelleFinanziamento(companyId, importoTarget),
    enabled: Boolean(companyId),
    staleTime: 60 * 60 * 1000, // 1h
    queryFn: async (): Promise<FvTabellaFinanziamento[]> => {
      let q = supabase
        .from("eic_tabelle_finanziamento")
        .select(
          "id, finanziaria_id, nome_prodotto, codice_condizione, tan_base, importo_min, importo_max, durate_disponibili, righe_count, attiva, data_decorrenza, data_scadenza, eic_finanziarie!inner(nome, ragione_sociale, attiva)",
        )
        .eq("company_id", companyId as string)
        .eq("attiva", true)
        .gte("righe_count", 1);
      if (importoTarget != null) {
        q = q.lte("importo_min", importoTarget).gte("importo_max", importoTarget);
      }
      const { data, error } = await q.order("nome_prodotto");
      if (error) throw error;
      const rows = (data as Array<Record<string, unknown>>) ?? [];
      return rows
        .filter((r) => {
          const f = r.eic_finanziarie as { attiva?: boolean } | null;
          return f?.attiva !== false;
        })
        .map((r) => ({
          id: String(r.id),
          finanziaria_id: String(r.finanziaria_id),
          finanziaria_nome: (r.eic_finanziarie as { nome?: string } | null)?.nome ?? null,
          nome_prodotto: String(r.nome_prodotto),
          codice_condizione: r.codice_condizione ? String(r.codice_condizione) : null,
          tan_base: r.tan_base != null ? Number(r.tan_base) : null,
          importo_min: Number(r.importo_min) || 0,
          importo_max: Number(r.importo_max) || 0,
          durate_disponibili: Array.isArray(r.durate_disponibili)
            ? (r.durate_disponibili as number[])
            : [],
          righe_count: Number(r.righe_count) || 0,
          attiva: Boolean(r.attiva),
          data_decorrenza: r.data_decorrenza ? String(r.data_decorrenza) : null,
          data_scadenza: r.data_scadenza ? String(r.data_scadenza) : null,
        }));
    },
  });
}

/**
 * Lookup rata reale dalla matrice eic_tabelle_finanziamento_righe.
 * Trova la riga col `importo_erogato` più vicino al target richiesto e
 * la `durata_mesi` esatta. Se non c'è match esatto sull'importo, usa
 * il più vicino (>=) o interpola lineare se serve.
 *
 * Restituisce null se la tabella non ha righe per quella durata o se
 * l'importo è fuori range.
 */
export function useLookupRataFv(
  tabellaId: string | null,
  importo: number | null,
  durataMesi: number | null,
) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.lookupRata(companyId, tabellaId, importo, durataMesi),
    enabled: Boolean(companyId && tabellaId && importo && importo > 0 && durataMesi && durataMesi > 0),
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<FvRigaFinanziamento | null> => {
      if (!tabellaId || !importo || !durataMesi) return null;
      const { data, error } = await supabase
        .from("eic_tabelle_finanziamento_righe")
        .select(
          "id, tabella_id, importo_erogato, durata_mesi, numero_rate, importo_rata, tan, taeg, importo_totale_dovuto, spese_istruttoria, spese_incasso_rata, interessi_cliente",
        )
        .eq("tabella_id", tabellaId)
        .eq("durata_mesi", durataMesi)
        .order("importo_erogato", { ascending: true });
      if (error) throw error;
      const rows = (data as Array<Record<string, unknown>>) ?? [];
      if (rows.length === 0) return null;
      // Trova la riga con importo_erogato più vicino (preferisci >= target)
      const target = importo;
      let exact: Record<string, unknown> | null = null;
      let geRow: Record<string, unknown> | null = null;
      let leRow: Record<string, unknown> | null = null;
      for (const r of rows) {
        const eImp = Number(r.importo_erogato);
        if (eImp === target) {
          exact = r;
          break;
        }
        if (eImp >= target && (!geRow || Number(geRow.importo_erogato) > eImp)) geRow = r;
        if (eImp <= target && (!leRow || Number(leRow.importo_erogato) < eImp)) leRow = r;
      }
      const chosen = exact ?? geRow ?? leRow;
      if (!chosen) return null;
      // Se l'importo target è diverso da quello tabulato, scaliamo la rata
      // proporzionalmente (best-effort: la tabella non copre tutti gli scaglioni).
      const importoTab = Number(chosen.importo_erogato);
      const fattore = importoTab > 0 ? target / importoTab : 1;
      return {
        id: String(chosen.id),
        tabella_id: String(chosen.tabella_id),
        importo_erogato: target, // ritorniamo target richiesto
        durata_mesi: Number(chosen.durata_mesi),
        numero_rate: Number(chosen.numero_rate),
        importo_rata: Math.round(Number(chosen.importo_rata) * fattore),
        tan: Number(chosen.tan),
        taeg: Number(chosen.taeg),
        importo_totale_dovuto: Math.round(Number(chosen.importo_totale_dovuto) * fattore),
        spese_istruttoria: chosen.spese_istruttoria ? Number(chosen.spese_istruttoria) : null,
        spese_incasso_rata: chosen.spese_incasso_rata ? Number(chosen.spese_incasso_rata) : null,
        interessi_cliente: chosen.interessi_cliente
          ? Math.round(Number(chosen.interessi_cliente) * fattore)
          : null,
      };
    },
  });
}

/**
 * Top 3 finanziamenti consigliati per importo+durata target.
 * Calcola la rata per ciascuna tabella attiva nel range, ordina per rata
 * crescente (ovvero TAEG migliore) e restituisce le prime 3.
 *
 * Usato per il "Confronto top 3 finanziarie" nel mockup p.6.
 */
export function useTopFinanziamentiFv(
  importo: number | null,
  durataMesi: number | null,
) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.topFinanziamenti(companyId, importo, durataMesi),
    enabled: Boolean(companyId && importo && importo > 0 && durataMesi && durataMesi > 0),
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<
      Array<FvTabellaFinanziamento & { rata: FvRigaFinanziamento }>
    > => {
      if (!importo || !durataMesi) return [];
      // 1) lista tabelle attive nel range
      const { data: tabs, error } = await supabase
        .from("eic_tabelle_finanziamento")
        .select(
          "id, finanziaria_id, nome_prodotto, codice_condizione, tan_base, importo_min, importo_max, durate_disponibili, righe_count, attiva, eic_finanziarie!inner(nome, attiva)",
        )
        .eq("company_id", companyId as string)
        .eq("attiva", true)
        .lte("importo_min", importo)
        .gte("importo_max", importo);
      if (error) throw error;
      const tabRows = (tabs as Array<Record<string, unknown>>) ?? [];
      const tabsFiltrate = tabRows.filter((r) => {
        const f = r.eic_finanziarie as { attiva?: boolean } | null;
        if (f?.attiva === false) return false;
        const dur = (r.durate_disponibili as number[]) ?? [];
        return dur.includes(durataMesi);
      });
      if (tabsFiltrate.length === 0) return [];

      // 2) per ogni tabella, lookup rata e ordinamento
      const results = await Promise.all(
        tabsFiltrate.map(async (t) => {
          const { data: righeData } = await supabase
            .from("eic_tabelle_finanziamento_righe")
            .select(
              "id, tabella_id, importo_erogato, durata_mesi, numero_rate, importo_rata, tan, taeg, importo_totale_dovuto, spese_istruttoria, spese_incasso_rata, interessi_cliente",
            )
            .eq("tabella_id", t.id as string)
            .eq("durata_mesi", durataMesi)
            .order("importo_erogato", { ascending: true });
          const righe = (righeData as Array<Record<string, unknown>>) ?? [];
          if (righe.length === 0) return null;
          // best-fit lookup
          let chosen = righe[0];
          for (const r of righe) {
            if (Number(r.importo_erogato) >= importo) {
              chosen = r;
              break;
            }
          }
          const importoTab = Number(chosen.importo_erogato);
          const fattore = importoTab > 0 ? importo / importoTab : 1;
          const tab: FvTabellaFinanziamento = {
            id: String(t.id),
            finanziaria_id: String(t.finanziaria_id),
            finanziaria_nome:
              (t.eic_finanziarie as { nome?: string } | null)?.nome ?? null,
            nome_prodotto: String(t.nome_prodotto),
            codice_condizione: t.codice_condizione ? String(t.codice_condizione) : null,
            tan_base: t.tan_base != null ? Number(t.tan_base) : null,
            importo_min: Number(t.importo_min) || 0,
            importo_max: Number(t.importo_max) || 0,
            durate_disponibili: Array.isArray(t.durate_disponibili)
              ? (t.durate_disponibili as number[])
              : [],
            righe_count: Number(t.righe_count) || 0,
            attiva: Boolean(t.attiva),
            data_decorrenza: null,
            data_scadenza: null,
          };
          const rata: FvRigaFinanziamento = {
            id: String(chosen.id),
            tabella_id: String(chosen.tabella_id),
            importo_erogato: importo,
            durata_mesi: Number(chosen.durata_mesi),
            numero_rate: Number(chosen.numero_rate),
            importo_rata: Math.round(Number(chosen.importo_rata) * fattore),
            tan: Number(chosen.tan),
            taeg: Number(chosen.taeg),
            importo_totale_dovuto: Math.round(Number(chosen.importo_totale_dovuto) * fattore),
            spese_istruttoria: chosen.spese_istruttoria ? Number(chosen.spese_istruttoria) : null,
            spese_incasso_rata: chosen.spese_incasso_rata
              ? Number(chosen.spese_incasso_rata)
              : null,
            interessi_cliente: chosen.interessi_cliente
              ? Math.round(Number(chosen.interessi_cliente) * fattore)
              : null,
          };
          return { ...tab, rata };
        }),
      );
      const valid = results.filter(
        (r): r is FvTabellaFinanziamento & { rata: FvRigaFinanziamento } => r !== null,
      );
      // Ordina per TAEG crescente (best deal first) poi rata crescente
      valid.sort((a, b) => a.rata.taeg - b.rata.taeg || a.rata.importo_rata - b.rata.importo_rata);
      return valid.slice(0, 3);
    },
  });
}

// ─── Tariffe aziendali compatibili con FV ──────────────────────────────────
// Filtra per vertical_associato in ('fotovoltaico', 'generico') + attive.
// Sostituisce gli hardcoded 30€/40€ del wizard step 5.
export interface FvTariffaAziendale {
  id: string;
  tipo: string;
  nome: string;
  descrizione: string | null;
  unita: string;
  unita_fatturazione?:string|null;
  attiva?:boolean|null;
  prezzo_costo: number;
  prezzo_vendita: number;
  vertical_associato: string | null;
}

export function useTariffeFv() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.tariffe(companyId),
    enabled: Boolean(companyId),
    staleTime: 0,
    queryFn: async (): Promise<FvTariffaAziendale[]> => {
      const { data, error } = await supabase
        .from("tariffe_aziendali")
        .select(
          "id, tipo, nome, descrizione, unita, unita_fatturazione, attiva, prezzo_costo, prezzo_vendita, vertical_associato",
        )
        .eq("company_id", companyId as string)
        .eq("attivo", true)
        .or("vertical_associato.eq.fotovoltaico,vertical_associato.eq.generico,vertical_associato.is.null")
        .order("tipo", { ascending: true })
        .order("nome", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as FvTariffaAziendale[]).filter(t=>t.attiva!==false);
    },
  });
}

// ─── Aggiungi/rimuovi componente / manodopera / servizio ────────────────────
export function useUpsertComponenti() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: {
      progetto_id: string;
      righe: Array<Omit<FvComponente, "id" | "progetto_id" | "created_at">>;
      replace?: boolean;
    }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (input.replace) {
        // Se la cancellazione fallisce non si inserisce: le righe nuove si sommerebbero alle vecchie
        // e il prezzo del preventivo (la somma delle righe) salirebbe, con la schermata che dice «salvato».
        const { error: errCancella } = await supabase
          .from("fv_componenti_progetto")
          .delete()
          .eq("progetto_id", input.progetto_id);
        if (errCancella) throw errCancella;
      }
      if (input.righe.length === 0) return;
      const payload = input.righe.map((r) => ({
        ...r,
        progetto_id: input.progetto_id,
      }));
      const { error } = await supabase
        .from("fv_componenti_progetto")
        .insert(payload as never);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: QK.componenti(companyId, vars.progetto_id) });
    },
  });
}

export function useUpsertManodopera() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: {
      progetto_id: string;
      righe: Array<Omit<FvManodopera, "id" | "progetto_id" | "created_at">>;
      replace?: boolean;
    }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (input.replace) {
        // Se la cancellazione fallisce non si inserisce: le righe nuove si sommerebbero alle vecchie
        // e il prezzo del preventivo (la somma delle righe) salirebbe, con la schermata che dice «salvato».
        const { error: errCancella } = await supabase
          .from("fv_manodopera_progetto")
          .delete()
          .eq("progetto_id", input.progetto_id);
        if (errCancella) throw errCancella;
      }
      if (input.righe.length === 0) return;
      const payload = input.righe.map((r) => ({
        ...r,
        progetto_id: input.progetto_id,
      }));
      const { error } = await supabase
        .from("fv_manodopera_progetto")
        .insert(payload as never);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: QK.manodopera(companyId, vars.progetto_id) });
    },
  });
}

export function useUpsertServizi() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: {
      progetto_id: string;
      righe: Array<Omit<FvServizio, "id" | "progetto_id" | "created_at">>;
      replace?: boolean;
    }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (input.replace) {
        // Se la cancellazione fallisce non si inserisce: le righe nuove si sommerebbero alle vecchie
        // e il prezzo del preventivo (la somma delle righe) salirebbe, con la schermata che dice «salvato».
        const { error: errCancella } = await supabase
          .from("fv_servizi_progetto")
          .delete()
          .eq("progetto_id", input.progetto_id);
        if (errCancella) throw errCancella;
      }
      if (input.righe.length === 0) return;
      const payload = input.righe.map((r) => ({
        ...r,
        progetto_id: input.progetto_id,
      }));
      const { error } = await supabase
        .from("fv_servizi_progetto")
        .insert(payload as never);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: QK.servizi(companyId, vars.progetto_id) });
    },
  });
}

// ─── Template PDF impresa ───────────────────────────────────────────────────
export function useTemplatePdf() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.templatePdf(companyId),
    enabled: Boolean(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fv_template_pdf")
        .select("id,company_id,logo_url,colore_primario,colore_accento,font_titoli,font_corpo,presentazione_impresa_html,foto_team_url,recensioni,cantieri_galleria,certificazioni,contatto_telefono,contatto_whatsapp,contatto_email,url_sito,scadenza_validita_preventivo_giorni,recesso_giorni,acconto_pct,updated_at,valore_proposta_html,garanzie_conversione,faq_items,condizioni_legali_attivo,condizioni_legali_testo,urgenza_attiva,urgenza_titolo,urgenza_descrizione,margine_target_pct,costo_kwp_base,costo_accumulo_kwh,costo_pratiche_default,manutenzione_annua_eur,cpl_max_sostenibile,capacita_installazioni_mese,zona_servita_note,categorie_prodotto_media,noleggio_operativo_attivo,noleggio_durata_default_mesi,noleggio_fattore_default,noleggio_aliquota_fiscale_pct,noleggio_note_legali,pdf_cover_hero,pdf_cover_subhero,pdf_cover_subhero_template,pdf_cover_eyebrow,pdf_cover_image_url,pdf_cover_overlay_opacity,pdf_cover_bg_color,pdf_cover_text_color,pdf_cover_show_client_card,pdf_cover_text_align,pdf_cover_logo_position,pdf_pages_order,chi_siamo_titolo,render_disclaimer,percorso_cliente_intro,consulente_descrizione_default,pdf_cta_finale_titolo,pdf_cta_finale_testo,pdf_cover_decoration_style,pdf_cover_show_decoration,pdf_cover_text_vertical,pdf_cover_overlay_style,pdf_cover_title_size,pdf_cover_subtitle_size,pdf_cover_eyebrow_size,gallery_lavori,pdf_cover_logo_url,usp,cronoprogramma,modulo_recesso_attivo,pdf_blocchi,condizioni_modello_id")
        .eq("company_id", companyId as string)
        .maybeSingle();
      if (error && error.code !== "PGRST116") throw error;
      return (data as Record<string, unknown> | null) ?? null;
    },
  });
}

export function useUpsertTemplatePdf() {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      // Come per Serramenti: nel modello il percorso delle immagini dell'azienda,
      // mai un link firmato (vedi supabase/functions/_shared/immaginiModelloPdf.ts).
      const riga = normalizzaImmaginiModello({ ...input, company_id: companyId }, CAMPI_IMMAGINE_FOTOVOLTAICO, companyId);
      const { error } = await supabase
        .from("fv_template_pdf")
        .upsert(riga as never, { onConflict: "company_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.templatePdf(companyId) });
    },
  });
}

// ─── Servizi catalogo per azienda ───────────────────────────────────────────
// Cache 1h: il catalogo servizi è company-scoped ma cambia raramente.
export function useServiziCatalogo() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: QK.servizioCatalogo(companyId),
    enabled: Boolean(companyId),
    staleTime: 60 * 60 * 1000, // 1h
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fv_servizi_catalogo")
        .select("*")
        .eq("company_id", companyId as string)
        .eq("attivo", true)
        .order("ordinamento");
      if (error) throw error;
      return (data as Array<Record<string, unknown>>) ?? [];
    },
  });
}

