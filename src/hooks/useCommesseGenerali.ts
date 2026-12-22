// src/hooks/useCommesseGenerali.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { isModelloGenerale, leggiRiepilogo, modelliValidi, type ModelloGenerale, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { leggiPrerequisiti, type PrerequisitiGenerale } from "@/lib/orders/generali/prerequisiti";

// Tabelle e RPC non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaviGenerali = {
  impostazioni: (companyId: string | undefined) => ["commesse-generali-impostazioni", companyId] as const,
  riepilogo: (generaleId: string | undefined) => ["commessa-generale-riepilogo", generaleId] as const,
  tutte: ["commessa-generale-riepilogo"] as const,
};

/** Il messaggio del database se è scritto per chi usa l'app; altrimenti uno generico. */
export function messaggioGenerale(e: unknown, cosa: string): string {
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === "PGRST202" && err.message?.includes("commessa_generale_aggiorna_con_codice")) {
    return "Il salvataggio combinato non è attivo. Salva il codice separatamente dagli altri dati.";
  }
  if (err?.code === "23505" && err.message?.includes("orders_company_order_code_uniq")) {
    return "Codice già in uso in questa azienda. Scegli un altro codice.";
  }
  if (err?.code === "42501" || err?.code === "22023" || err?.code === "P0002" || err?.code === "23514") {
    // Nel database la pagina ha ancora il nome di prima (22/12/2026).
    return err.message?.replace("Impostazioni → Commesse generali", "Impostazioni → Tipi di commessa") ?? `Non è stato possibile salvare ${cosa}.`;
  }
  return `Non è stato possibile salvare ${cosa}. Riprova tra poco.`;
}

/**
 * Quali modelli di commessa generale ha acceso l'azienda. Senza scelta: nessuno. Se la lettura fallisce si
 * riprova e restano le ultime scelte lette; prima un errore di rete valeva come «tutto spento» per cinque minuti.
 */
export function useImpostazioniCommesseGenerali() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: chiaviGenerali.impostazioni(companyId),
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ modelli: ModelloGenerale[]; disponibile: boolean; configurata: boolean; commessaCliente: boolean; commessaInterna: boolean }> => {
      const { data, error } = await db
        .from("company_commesse_generali_settings")
        // «*» e non l'elenco: finché manca la colonna della commessa interna la lettura non deve fallire.
        .select("*")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return {
        modelli: modelliValidi(data?.modelli_attivi),
        disponibile: true,
        configurata: !!data,
        // Senza riga, o con una riga vecchia: la commessa cliente è accesa.
        commessaCliente: data?.commessa_cliente_attiva !== false,
        commessaInterna: data?.commessa_interna_attiva === true,
      };
    },
  });

  const salva = useMutation({
    mutationFn: async (modelli: ModelloGenerale[]) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { data, error } = await db.rpc("commesse_generali_impostazioni_salva", { p_company_id: companyId, p_modelli: modelli });
      if (error) throw error;
      return modelliValidi(data);
    },
    onSuccess: (modelli) => {
      // La risposta contiene le scelte salvate: niente ritorno momentaneo ai valori di prima.
      qc.setQueryData(chiaviGenerali.impostazioni(companyId), (prima: { commessaCliente?: boolean; commessaInterna?: boolean } | undefined) => ({
        modelli, disponibile: true, configurata: true, commessaCliente: prima?.commessaCliente !== false, commessaInterna: !!prima?.commessaInterna,
      }));
    },
  });

  /** L'azienda lavora anche su commessa per clienti, o fa solo commesse generali. */
  const salvaCommessaCliente = useMutation({
    mutationFn: async (attiva: boolean) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { data, error } = await db.rpc("commesse_generali_commessa_cliente_salva", { p_company_id: companyId, p_attiva: attiva });
      if (error) throw error;
      return data === true;
    },
    onSuccess: (attiva) => {
      qc.setQueryData(chiaviGenerali.impostazioni(companyId), (prima: { modelli?: ModelloGenerale[]; commessaInterna?: boolean } | undefined) => ({
        modelli: prima?.modelli ?? [], disponibile: true, configurata: true, commessaCliente: attiva, commessaInterna: !!prima?.commessaInterna,
      }));
    },
  });

  /** I lavori per te: capannone, showroom. Spenta in partenza. */
  const salvaCommessaInterna = useMutation({
    mutationFn: async (attiva: boolean) => {
      if (!companyId) throw new Error("Seleziona un’azienda prima di salvare.");
      const { data, error } = await db.rpc("commessa_interna_impostazione_salva", { p_company_id: companyId, p_attiva: attiva });
      if (error) throw error;
      return data === true;
    },
    onSuccess: (attiva) => {
      qc.setQueryData(chiaviGenerali.impostazioni(companyId), (prima: { modelli?: ModelloGenerale[]; commessaCliente?: boolean } | undefined) => ({
        modelli: prima?.modelli ?? [], disponibile: true, configurata: true, commessaCliente: prima?.commessaCliente !== false, commessaInterna: attiva,
      }));
    },
  });

  return {
    modelli: query.data?.modelli ?? [],
    /** false = «Commessa cliente» non compare in «Nuova Commessa» e la rotta di creazione rimanda all'elenco. */
    commessaCliente: query.data?.commessaCliente ?? true,
    salvaCommessaCliente,
    commessaInterna: query.data?.commessaInterna ?? false,
    salvaCommessaInterna,
    /** false = le scelte non si leggono: la pagina lo dice invece di mostrare interruttori spenti che non sono i tuoi. */
    disponibile: query.data !== undefined,
    refetch: query.refetch,
    attiva: (query.data?.modelli.length ?? 0) > 0,
    /** L'azienda ha toccato almeno una volta questa impostazione: solo allora possono esistere generali. */
    configurata: query.data?.configurata ?? false,
    isLoading: query.isLoading,
    salva,
  };
}

/** Tutti i numeri di una generale in una lettura sola. */
export function useRiepilogoGenerale(generaleId: string | undefined) {
  return useQuery({
    queryKey: chiaviGenerali.riepilogo(generaleId),
    enabled: !!generaleId,
    staleTime: 30_000,
    queryFn: async (): Promise<RiepilogoGenerale> => {
      const { data, error } = await db.rpc("commessa_generale_riepilogo", { p_generale_id: generaleId });
      if (error) throw error;
      const r = leggiRiepilogo(data);
      if (!r) throw new Error("Commessa generale non trovata.");
      return r;
    },
  });
}

/** Cosa serve per lavorare sull'operazione: operai, ditte, clienti, dati fiscali dell'azienda. */
export function usePrerequisitiGenerale(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["commessa-generale-prerequisiti", generaleId],
    enabled: !!generaleId && enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<PrerequisitiGenerale | null> => {
      const { data, error } = await db.rpc("generale_prerequisiti", { p_generale_id: generaleId });
      if (error) throw error;
      return leggiPrerequisiti(data);
    },
  });
}

export interface NuovaGenerale {
  codice?: string;
  modello: ModelloGenerale;
  nome: string;
  clienteId: string | null;
  valore: number | null;
}

export function useCreaGenerale() {
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: NuovaGenerale): Promise<string> => {
      if (!effectiveCompany?.id) throw new Error("Seleziona un’azienda prima di creare la commessa.");
      const { data, error } = await db.rpc("commessa_generale_crea", {
        p_company_id: effectiveCompany.id,
        p_modello: v.modello,
        p_nome: v.nome,
        p_cliente_id: v.clienteId,
        p_valore: v.valore,
        p_codice: v.codice?.trim() || null,
      });
      if (error) throw error;
      if (typeof data !== "string") throw new Error("La commessa generale non risulta creata. Ricarica la pagina.");
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

export function useAggiornaGenerale(generaleId: string) {
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { nome: string; valore: number | null; modello: ModelloGenerale; codice?: string; codicePrecedente?: string | null; soloCodice?: boolean }) => {
      const cambia = v.codice !== undefined;
      // Come in EditOrder, per il solo codice basta una scrittura soggetta a RLS.
      if (cambia && v.soloCodice) {
        if (!effectiveCompany?.id || !v.codice?.trim()) throw new Error("Azienda o codice mancanti.");
        const q = db.from("orders").update({ order_code: v.codice.trim() })
          .eq("company_id", effectiveCompany.id).eq("id", generaleId)
          .eq("workflow_kind", "generale").is("deleted_at", null);
        const confronto = v.codicePrecedente == null ? q.is("order_code", null) : q.eq("order_code", v.codicePrecedente);
        const { data, error } = await confronto.select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw Object.assign(new Error("Codice cambiato o commessa non modificabile. Ricarica la pagina."), { code: "P0002" });
        return;
      }
      const { error } = await db.rpc(cambia ? "commessa_generale_aggiorna_con_codice" : "commessa_generale_aggiorna", {
        ...(cambia ? { p_codice: v.codice, p_codice_precedente: v.codicePrecedente ?? null } : {}),
        p_generale_id: generaleId, p_nome: v.nome, p_valore: v.valore, p_modello: v.modello,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chiaviGenerali.riepilogo(generaleId) });
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

/** Le commesse che si possono mettere dentro una generale: commesse normali dell'azienda, non cancellate. */
export function useCommesseCollegabili(generaleId: string | undefined, enabled: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["commesse-collegabili", companyId, generaleId],
    enabled: !!companyId && !!generaleId && enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db
        .from("orders")
        .select("id, order_code, description, client_name, customer_id, total_amount, commessa_generale_id, created_at")
        .eq("company_id", companyId!)
        .eq("workflow_kind", "commessa")
        .neq("order_type", "interna")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return ((data ?? []) as {
        id: string; order_code: string | null; description: string | null; client_name: string | null;
        customer_id: string | null; total_amount: number | null; commessa_generale_id: string | null;
      }[]).filter((o) => o.commessa_generale_id !== generaleId);
    },
  });
}

/** Una commessa è entrata o uscita da una generale: tutto ciò che lo mostra va riletto, anche la generale da cui è uscita. */
export function invalidaAppartenenza(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [chiaviGenerali.tutte, ["commesse-collegabili"], ["order-contract-link"], ["mappa-commesse-generali"], ["generale-della-commessa"], ["orders"]]) {
    void qc.invalidateQueries({ queryKey });
  }
}

export function useCollegaCommesse(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (commesse: string[]): Promise<number> => {
      const { data, error } = await db.rpc("commessa_generale_collega", { p_generale_id: generaleId, p_commesse: commesse });
      if (error) throw error;
      return typeof data === "number" ? data : 0;
    },
    onSuccess: () => {
      invalidaAppartenenza(qc);
    },
  });
}

export function useScollegaCommessa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (commessaId: string) => {
      const { error } = await db.rpc("commessa_generale_scollega", { p_commessa_id: commessaId });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidaAppartenenza(qc);
    },
  });
}

/** Sposta una commessa in un'altra generale: collegarla la toglie da quella in cui stava. */
export function useSpostaCommessa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ generaleId, commessaId }: { generaleId: string; commessaId: string }) => {
      const { error } = await db.rpc("commessa_generale_collega", { p_generale_id: generaleId, p_commesse: [commessaId] });
      if (error) throw error;
    },
    onSuccess: () => invalidaAppartenenza(qc),
  });
}

/**
 * Una generale nuova con dentro commesse che esistono già. Sono due passi: se il secondo non riesce
 * la generale resta, vuota, e chi chiama lo dice (le commesse si collegano dalla sua pagina).
 */
export function useRaggruppaCommesse() {
  const crea = useCreaGenerale();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ nuova, commesse }: { nuova: NuovaGenerale; commesse: string[] }): Promise<{ id: string; collegate: boolean }> => {
      const id = await crea.mutateAsync(nuova);
      const { error } = await db.rpc("commessa_generale_collega", { p_generale_id: id, p_commesse: commesse });
      return { id, collegate: !error };
    },
    onSuccess: () => invalidaAppartenenza(qc),
  });
}

/** Le altre generali dell'azienda, per spostarci una commessa. */
export function useAltreGenerali(generaleId: string, enabled: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery({
    queryKey: ["altre-generali", companyId, generaleId],
    enabled: !!companyId && enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db
        .from("orders")
        .select("id, order_code, description")
        .eq("company_id", companyId!)
        .eq("workflow_kind", "generale")
        .is("deleted_at", null)
        .neq("id", generaleId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as { id: string; order_code: string | null; description: string | null }[];
    },
  });
}

/** Quante misure del contratto ha la commessa: restano nel contratto di partenza se la si sposta. */
export function useMisureDellaCommessa(figliaId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["misure-della-commessa", figliaId],
    enabled,
    staleTime: 30_000,
    meta: { silent: true },
    queryFn: async (): Promise<number> => {
      const { count, error } = await db.from("generale_misure").select("id", { count: "exact", head: true }).eq("figlia_id", figliaId);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export interface MappaGenerali {
  /** Per ogni generale: quante commesse contiene. */
  figliePerGenerale: Map<string, number>;
  /** Per ogni commessa dentro una generale: il codice (o il nome) della generale. */
  generaleDellaFiglia: Map<string, { id: string; etichetta: string }>;
  /**
   * Caparre, acconti e saldi registrati sulle unità (modulo Unità), per commessa: sono incassi veri
   * che non passano da rate e fatture. Facoltativa: manca dove non ci sono unità.
   */
  incassiUnita?: Map<string, number>;
  /** Le permute delle unità: pagano il prezzo senza essere un incasso, quindi tolgono solo dal «da incassare». */
  permuteUnita?: Map<string, number>;
  /**
   * Lo stato di vendita delle unità, per commessa. Per un'unità è questo che conta, non lo stato di
   * lavorazione della commessa (che nasce con quello predefinito dell'azienda, spesso «Contratto
   * Firmato»): un'unità libera o prenotata non è un contratto e il suo listino non è da incassare.
   */
  statoVenditaUnita?: Map<string, StatoVenditaUnita>;
}

export type StatoVenditaUnita = "libera" | "prenotata" | "compromesso" | "rogitata";
/** Libera o prenotata: nessun prezzo pattuito con un acquirente, quindi niente da incassare. */
export const unitaInVendita = (stato: StatoVenditaUnita | undefined) => stato === "libera" || stato === "prenotata";

const MAPPA_VUOTA: MappaGenerali = { figliePerGenerale: new Map(), generaleDellaFiglia: new Map() };

/**
 * Per la lista commesse: chi è una generale e chi sta dentro quale. Una lettura sola e leggera;
 * nessuna per le aziende che non hanno mai acceso la funzione, e una lista vuota se fallisce.
 */
export function useMappaGenerali(): MappaGenerali {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { configurata } = useImpostazioniCommesseGenerali();
  const { data } = useQuery({
    queryKey: ["mappa-commesse-generali", companyId],
    enabled: !!companyId && configurata,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<MappaGenerali> => {
      try {
        const { data: righe, error } = await db
          .from("orders")
          .select("id, order_code, description, workflow_kind, commessa_generale_id")
          .eq("company_id", companyId!)
          .is("deleted_at", null)
          .or("workflow_kind.eq.generale,commessa_generale_id.not.is.null")
          .limit(5000);
        if (error) throw error;
        const lista = (righe ?? []) as { id: string; order_code: string | null; description: string | null; workflow_kind: string; commessa_generale_id: string | null }[];
        const generali = new Map(lista.filter((r) => r.workflow_kind === "generale").map((r) => [r.id, r.order_code || r.description || "Commessa generale"]));
        const figliePerGenerale = new Map<string, number>([...generali.keys()].map((id) => [id, 0]));
        const generaleDellaFiglia = new Map<string, { id: string; etichetta: string }>();
        for (const r of lista) {
          if (!r.commessa_generale_id || !generali.has(r.commessa_generale_id)) continue;
          figliePerGenerale.set(r.commessa_generale_id, (figliePerGenerale.get(r.commessa_generale_id) ?? 0) + 1);
          generaleDellaFiglia.set(r.id, { id: r.commessa_generale_id, etichetta: generali.get(r.commessa_generale_id)! });
        }
        const { incassi: incassiUnita, permute: permuteUnita, statoVendita: statoVenditaUnita } = await leggiMovimentiUnita(companyId!);
        return { figliePerGenerale, generaleDellaFiglia, incassiUnita, permuteUnita, statoVenditaUnita };
      } catch {
        return MAPPA_VUOTA;
      }
    },
  });
  return data ?? MAPPA_VUOTA;
}

export interface SorellaGenerale { id: string; codice: string | null; nome: string }
export interface GeneraleDi {
  id: string;
  /** Vuoto: è la commessa comune di più clienti. */
  clienteId?: string | null;
  codice: string | null;
  nome: string | null;
  modello: ModelloGenerale | null;
  /** Le commesse della stessa generale, in ordine di codice (compresa questa). */
  sorelle: SorellaGenerale[];
}

/**
 * In cima a una commessa che sta dentro una generale: la generale e le commesse sorelle,
 * per tornare indietro e passare da una all'altra. Letture semplici, senza «embed» tra orders e
 * orders (dipende dalla cache dello schema di PostgREST). Silenzioso se la lettura fallisce.
 */
export function useGeneraleDellaCommessa(orderId: string | undefined) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  // Senza la funzione mai accesa non esistono generali: nessuna lettura in più sulle commesse di tutti.
  const { configurata } = useImpostazioniCommesseGenerali();
  return useQuery({
    queryKey: ["generale-della-commessa", companyId, orderId],
    enabled: !!companyId && !!orderId && configurata,
    staleTime: 60_000,
    meta: { silent: true },
    queryFn: async (): Promise<GeneraleDi | null> => {
      try {
        const { data: figlia, error } = await db
          .from("orders").select("commessa_generale_id")
          .eq("id", orderId!).eq("company_id", companyId!).maybeSingle();
        const generaleId = figlia?.commessa_generale_id as string | null | undefined;
        if (error || !generaleId) return null;
        const [g, scheda, sorelle] = await Promise.all([
          db.from("orders").select("id, order_code, description, customer_id").eq("id", generaleId).eq("company_id", companyId!).is("deleted_at", null).maybeSingle(),
          db.from("commesse_generali").select("modello").eq("order_id", generaleId).maybeSingle(),
          db.from("orders").select("id, order_code, description")
            .eq("company_id", companyId!).eq("commessa_generale_id", generaleId).is("deleted_at", null)
            .order("order_code", { ascending: true, nullsFirst: false }).limit(500),
        ]);
        if (g.error || !g.data) return null;
        const modello = scheda.data?.modello;
        return {
          id: g.data.id,
          codice: g.data.order_code ?? null,
          clienteId: g.data.customer_id ?? null,
          nome: g.data.description ?? null,
          modello: isModelloGenerale(modello) ? modello : null,
          sorelle: ((sorelle.data ?? []) as { id: string; order_code: string | null; description: string | null }[])
            .map((x) => ({ id: x.id, codice: x.order_code, nome: x.description || "Commessa senza nome" })),
        };
      } catch {
        return null;
      }
    },
  });
}

/** C'è almeno una commessa «Manutenzioni»? Solo allora esiste la colonna che ne segna le schede. */
export async function haManutenzioniNelleCommesse(companyId: string, signal?: AbortSignal): Promise<boolean> {
  try {
    let lettura = db.from("commesse_generali").select("order_id").eq("company_id", companyId).eq("modello", "manutenzione").limit(1);
    // La Regia lega ogni lettura all'azienda della scheda e la interrompe se si cambia pagina.
    if (signal) lettura = lettura.setHeader("x-azienda-scheda", companyId).abortSignal(signal);
    const { data, error } = await lettura;
    return !error && !!data?.length;
  } catch {
    return false;
  }
}

/** Una lettura di `orders` senza le schede di manutenzione: dieci caldaie non sono dieci cantieri aperti. */
export function senzaManutenzioni<T>(lettura: T, presenti: boolean): T {
  // La colonna non è ancora nei tipi generati: cast localizzato.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return presenti ? (lettura as any).eq("di_manutenzione", false) : lettura;
}

/** Le commesse interne: lavori per sé, con costi ma senza ricavi. Vuoto se la lettura fallisce. */
export async function leggiIdInterne(companyId: string): Promise<string[]> {
  try {
    const { data, error } = await db.from("orders").select("id").eq("company_id", companyId).eq("order_type", "interna").is("deleted_at", null).limit(5000);
    if (error) throw error;
    return ((data ?? []) as { id: string }[]).map((r) => r.id);
  } catch {
    return [];
  }
}

/** Gli id che non sono un lavoro venduto a un cliente: generali, schede di manutenzione, commesse interne. Vuoto se la lettura fallisce. */
export async function leggiIdFuoriDalVenduto(companyId: string): Promise<string[]> {
  const [generali, interne] = await Promise.all([leggiIdGenerali(companyId), leggiIdInterne(companyId)]);
  return [...generali, ...interne];
}

/** Gli id delle commesse generali e delle schede di manutenzione. Vuoto se la lettura fallisce. */
export async function leggiIdGenerali(companyId: string): Promise<string[]> {
  try {
    const { data, error } = await db.from("orders").select("id").eq("company_id", companyId).eq("workflow_kind", "generale").is("deleted_at", null).limit(5000);
    if (error) throw error;
    const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
    if (!ids.length) return ids;
    // Nemmeno le schede di manutenzione sono lavori a importo.
    if (!(await haManutenzioniNelleCommesse(companyId))) return ids;
    const schede = await db.from("orders").select("id").eq("company_id", companyId).eq("di_manutenzione", true).eq("workflow_kind", "commessa").is("deleted_at", null).limit(5000);
    return [...ids, ...((schede.data ?? []) as { id: string }[]).map((r) => r.id)];
  } catch {
    return [];
  }
}

// ── Costi comuni: criterio e quote ────────────────────────────────────────────

export type CriterioRipartizioneScelto = "auto" | "millesimi" | "mq" | "importo" | "parti_uguali";
const CRITERI_AMMESSI: readonly CriterioRipartizioneScelto[] = ["auto", "millesimi", "mq", "importo", "parti_uguali"];

/** Il criterio scelto per dividere i costi comuni della generale; «auto» se non scelto o non ancora disponibile. */
export function useCriterioRipartizione(generaleId: string | undefined) {
  return useQuery({
    queryKey: ["generale-criterio-ripartizione", generaleId],
    enabled: !!generaleId,
    staleTime: 60_000,
    meta: { silent: true },
    // `disponibile` = il database ha già la colonna (migrazione 20281031174000): solo allora si può scegliere.
    queryFn: async (): Promise<{ criterio: CriterioRipartizioneScelto; disponibile: boolean }> => {
      try {
        const { data, error } = await db.from("commesse_generali").select("*").eq("order_id", generaleId!).maybeSingle();
        if (error || !data) return { criterio: "auto", disponibile: false };
        const riga = data as { criterio_ripartizione?: unknown };
        const v = riga.criterio_ripartizione;
        return {
          criterio: CRITERI_AMMESSI.includes(v as CriterioRipartizioneScelto) ? (v as CriterioRipartizioneScelto) : "auto",
          disponibile: "criterio_ripartizione" in riga,
        };
      } catch {
        return { criterio: "auto", disponibile: false };
      }
    },
  });
}

export function useSalvaCriterioRipartizione(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (criterio: CriterioRipartizioneScelto) => {
      const { error } = await db.rpc("commessa_generale_criterio", { p_generale_id: generaleId, p_criterio: criterio });
      if (error) {
        if (error.code === "PGRST202" || error.code === "42883") {
          throw Object.assign(new Error("La scelta del criterio sarà disponibile col prossimo aggiornamento dell'app."), { code: "22023" });
        }
        throw error;
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["generale-criterio-ripartizione", generaleId] });
      void qc.invalidateQueries({ queryKey: ["generale-costi-comuni", generaleId] });
    },
  });
}

/** I costi registrati sulla generale stessa (terreno, oneri, costi generali di cantiere): il totale da ripartire. */
export function useCostiSullaGenerale(generaleId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["generale-costi-comuni", generaleId],
    enabled: !!generaleId && enabled,
    staleTime: 30_000,
    meta: { silent: true },
    queryFn: async ({ signal }): Promise<number> => {
      const [dati] = await leggiEconomiaCommesse<{ consuntivo: number | string | null }>([generaleId!], { colonne: "consuntivo", signal });
      const consuntivo = dati?.consuntivo;
      const totale = typeof consuntivo === "string" && consuntivo.trim() ? Number(consuntivo) : consuntivo;
      if (typeof totale !== "number" || !Number.isFinite(totale)) throw new Error("Totale dei costi comuni non disponibile.");
      return totale;
    },
  });
}

/** Caparre, acconti e saldi registrati sull'unità di questa commessa (0 se non è un'unità). */
export function useIncassiUnita(orderId: string | undefined) {
  const { effectiveCompany } = useAuth();
  const { configurata } = useImpostazioniCommesseGenerali();
  return useQuery({
    queryKey: ["incassi-unita", effectiveCompany?.id, orderId],
    enabled: !!orderId && !!effectiveCompany?.id && configurata,
    staleTime: 30_000,
    meta: { silent: true },
    queryFn: async (): Promise<{ incassi: number; permute: number; cassa:number; daCollegare:number }> => {
      const vuoto = { incassi: 0, permute: 0,cassa:0,daCollegare:0 };
      const { data: u, error } = await db.from("unita_immobiliari").select("id").eq("order_id", orderId!).maybeSingle();
      if (error) throw error;
      if (!u) return vuoto;
      const { data: m, error: e2 } = await db.from("unita_movimenti").select("importo, tipo,importo_cassa,prima_nota_id").eq("unita_id", (u as { id: string }).id).is('stornato_at',null);
      if (e2) throw e2;
      return ((m ?? []) as { importo: number | string; tipo: string;importo_cassa:number|null;prima_nota_id:string|null }[]).reduce(
        (t, x) => (x.tipo === "permuta" ? { ...t, permute: t.permute + Number(x.importo || 0) } : { ...t, incassi: t.incassi + Number(x.importo || 0),cassa:t.cassa+(x.prima_nota_id?Number(x.importo_cassa??0):0),daCollegare:t.daCollegare+(x.prima_nota_id?0:1) }),
        vuoto,
      );
    },
  });
}

/**
 * Caparre, acconti e saldi delle unità in vendita, per commessa dell'unità. Due letture semplici;
 * mappa vuota se il modulo Unità non c'è o la lettura fallisce (la lista funziona lo stesso).
 */
export async function leggiIncassiUnita(companyId: string): Promise<Map<string, number>> {
  return (await leggiMovimentiUnita(companyId)).incassi;
}

/**
 * Caparre, acconti e saldi delle unità, a parte le permute (pagano il prezzo ma non sono incassi),
 * e lo stato di vendita di ogni unità, per commessa.
 */
export async function leggiMovimentiUnita(companyId: string): Promise<{
  incassi: Map<string, number>; permute: Map<string, number>; statoVendita: Map<string, StatoVenditaUnita>;
}> {
  const incassi = new Map<string, number>();
  const permute = new Map<string, number>();
  const statoVendita = new Map<string, StatoVenditaUnita>();
  try {
    const [unita, movimenti] = await Promise.all([
      db.from("unita_immobiliari").select("id, order_id, stato_vendita").eq("company_id", companyId).limit(5000),
      db.from("unita_movimenti").select("unita_id, importo, tipo").eq("company_id", companyId).is('stornato_at',null).limit(20000),
    ]);
    if (unita.error || movimenti.error) return { incassi, permute, statoVendita };
    const righe = (unita.data ?? []) as { id: string; order_id: string; stato_vendita: StatoVenditaUnita | null }[];
    const ordineDi = new Map(righe.map((u) => [u.id, u.order_id]));
    // Una scheda immobiliare rimasta dopo lo scollegamento non trasforma
    // il contratto autonomo in un prezzo di listino. Incassi e permute restano storici.
    if (righe.length) {
      const scollegate = new Set<string>();
      for (let i = 0; i < righe.length; i += 100) {
        const autonome = await db.from("orders").select("id")
          .eq("company_id", companyId).is("deleted_at", null)
          .is("commessa_generale_id", null).eq("workflow_kind", "commessa")
          .in("id", righe.slice(i, i + 100).map(u => u.order_id));
        if (!autonome.error) for (const o of autonome.data ?? []) scollegate.add(o.id);
      }
      for (const u of righe) if (u.stato_vendita && !scollegate.has(u.order_id)) statoVendita.set(u.order_id, u.stato_vendita);
    }
    for (const m of (movimenti.data ?? []) as { unita_id: string; importo: number | string; tipo: string }[]) {
      const ordine = ordineDi.get(m.unita_id);
      if (!ordine) continue;
      const dove = m.tipo === "permuta" ? permute : incassi;
      dove.set(ordine, (dove.get(ordine) ?? 0) + Number(m.importo || 0));
    }
  } catch { /* la lista funziona anche senza */ }
  return { incassi, permute, statoVendita };
}

/**
 * Salva i dati della generale (scheda «Dati», 20290322135000): cliente, indirizzo, inizio e fine
 * lavori vanno sulla commessa; responsabile, note e le sezioni per tipologia in `dati`. Si manda
 * solo quello che cambia; una sezione si manda intera, un campo vuoto si manda null.
 */
export function useSalvaDatiGenerale(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (dati: Record<string, unknown>) => {
      const { error } = await db.rpc("commessa_generale_dati_salva", { p_generale_id: generaleId, p_dati: dati });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chiaviGenerali.riepilogo(generaleId) });
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}

/** Chiude o riapre l'operazione (20290402110000): da chiusa il piano non prevede più nulla «a finire». */
export function useChiusuraGenerale(generaleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (chiusa: boolean) => {
      const { error } = await db.rpc("commessa_generale_chiusura", { p_generale_id: generaleId, p_chiusa: chiusa });
      if (error) throw error;
    },
    onSuccess: () => {
      const canale = supabase.getChannels().find(c => c.topic === "realtime:piano-generale-" + generaleId);
      if (canale) void canale.send({type:"broadcast",event:"rileggi",payload:{}}).catch((): void => {});
      void qc.invalidateQueries({ queryKey: chiaviGenerali.riepilogo(generaleId) });
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });
}
