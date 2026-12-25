import { salvaOpportunita } from "@/lib/salvaOpportunita";
import { enrichCommercialOpportunities } from '@/lib/commercial/api';
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { queryKeys } from "@/lib/queryKeys";
import { useEffect, useMemo } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { withAbortableClientTimeout, retryListQuery } from "@/lib/query-timeout";
import { withHeavyDatabaseRead } from "@/lib/limitHeavyReads";
import { creaPrimePagineCancellabili } from "@/lib/marketing/primePagineCancellabili";
import { subscribeChannel } from "@/lib/realtime/subscribeChannel";
import { createLiveRefresh } from "@/lib/realtime/createLiveRefresh";
import { stessaColonna, type FiltriServerOpportunita } from "@/lib/marketingOpportunities";
import { LIMITE_CESTINO, rigaCestino, type OpportunitaNelCestino, type RigaCestinoGrezza } from "@/lib/opportunitaCestino";

export function usePipelines() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: queryKeys.pipelines.list(companyId),
    queryFn: async ({ signal }) => {
      const { data, error } = await withAbortableClientTimeout(
        (requestSignal) => supabase
          .from("marketing_pipelines")
          .select("*, marketing_pipeline_stages(id, name, position, auto_status, stalled_threshold_days)")
          .eq("company_id", companyId!)
          .order("position").abortSignal(requestSignal),
        "Caricamento pipeline opportunità",
        undefined,
        signal,
      );
      if (error) throw error;
      return data.map((p: any) => ({
        ...p,
        marketing_pipeline_stages: (p.marketing_pipeline_stages || []).sort((a: any, b: any) => a.position - b.position),
      }));
    },
    enabled: !!companyId,
    // Timeout transitorio al primo load → 1 retry (era retry:false: il
    // kanban restava in errore al primo colpo freddo).
    retry: retryListQuery,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });
}

function canEditOpportunities(permissions: ReturnType<typeof usePermissions>) {
  return !permissions.isLoading && !permissions.loadError && !permissions.solaLettura && permissions.canEditMarketingOpportunities;
}

function validateOpportunityPayload(data: Record<string, any>) {
  if ("contact_id" in data && !data.contact_id) throw new Error("Seleziona un contatto");
  if ("pipeline_id" in data && !data.pipeline_id) throw new Error("Seleziona una pipeline");
  if ("stage_id" in data && !data.stage_id) throw new Error("Seleziona una fase");
  if ("name" in data && !String(data.name || "").trim()) throw new Error("Inserisci il nome dell'opportunità");
  if ("value" in data && data.value !== null && data.value !== undefined && data.value !== "") {
    const numericValue = Number(data.value);
    if (!Number.isFinite(numericValue) || numericValue < 0) throw new Error("Il valore economico deve essere un numero positivo");
  }
  if ("status" in data && data.status === "lost" && !data.lost_reason_category && !data.lost_reason && !data.loss_reason) {
    throw new Error("Indica il motivo prima di segnare l'opportunità come persa");
  }
}

function aBlocchi<T>(elementi: readonly T[], dimensione: number): T[][] {
  const blocchi: T[][] = [];
  for (let i = 0; i < elementi.length; i += dimensione) blocchi.push(elementi.slice(i, i + dimensione));
  return blocchi;
}

/**
 * Filtro «vede solo i propri» per le opportunità: un'opportunità è mia se ne
 * sono venditore, call center o follower — lo stesso criterio delle regole del
 * database (migrazione 20280914000010).
 *
 * Prima si guardava solo `assigned_to`: un operatore di call center assegnato
 * come call center non vedeva nulla (Venusia, BeMade, 11/09/2026).
 */
export function filtroSoloMiei(userId: string): string {
  return `assigned_to.eq.${userId},call_center_id.eq.${userId},follower_id.eq.${userId}`;
}

export async function enrichPage(data: any[], companyId: string) {
  data = await enrichCommercialOpportunities(data, companyId);
  // Profili di venditore e call center (nome, iniziali, foto per l'avatar).
  const assignedIds = [...new Set(
    data.flatMap((o) => [o.assigned_to, o.call_center_id]).filter(Boolean),
  )];
  const profilesMap: Record<string, { first_name: string; last_name: string; avatar_url?: string | null }> = {};
  if (assignedIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, first_name, last_name, avatar_url")
      .in("id", assignedIds);
    if (profiles) {
      profiles.forEach((p: any) => { profilesMap[p.id] = p; });
    }
  }

  const oppIds = data.map((o) => o.id);
  const contactIds = [...new Set(data.filter((o) => o.contact_id).map((o) => o.contact_id))];
  const notesCountMap: Record<string, number> = {};
  const docsCountMap: Record<string, number> = {};
  const appointmentMap: Record<string, { date: string; time: string | null }> = {};
  // Giorno ITALIANO, non UTC (convenzione anti UTC-drift del progetto).
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

  if (oppIds.length > 0) {
    // Chunk da 100 id: PostgREST tronca comunque a max_rows (1000) per
    // chiamata — con 500 opportunità in un colpo solo i badge note/documenti
    // si azzeravano in silenzio oltre le 1000 righe totali.
    const chunk = <T,>(arr: T[], size: number): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
      return out;
    };
    const oppChunks = chunk(oppIds, 100);
    const contactChunks = chunk(contactIds, 100);

    const [notesResults, docsResults, apptResults] = await Promise.all([
      Promise.all(oppChunks.map((ids) =>
        supabase.from("marketing_contact_notes").select("opportunity_id").eq("company_id", companyId).eq("automatica", false).in("opportunity_id", ids).limit(1000),
      )),
      Promise.all(oppChunks.map((ids) =>
        supabase.from("marketing_documents").select("opportunity_id").eq("company_id", companyId).in("opportunity_id", ids).limit(1000),
      )),
      Promise.all(contactChunks.map((ids) =>
        supabase
          .from("appointments")
          .select("contact_id, appointment_date, appointment_time")
          .eq("company_id", companyId)
          .in("contact_id", ids)
          .gte("appointment_date", today)
          .neq("status", "annullato")
          .order("appointment_date", { ascending: true })
          .order("appointment_time", { ascending: true, nullsFirst: false })
          .limit(1000),
      )),
    ]);

    for (const res of notesResults) {
      res?.data?.forEach((n: any) => {
        if (n.opportunity_id) notesCountMap[n.opportunity_id] = (notesCountMap[n.opportunity_id] || 0) + 1;
      });
    }
    for (const res of docsResults) {
      res?.data?.forEach((d: any) => {
        if (d.opportunity_id) docsCountMap[d.opportunity_id] = (docsCountMap[d.opportunity_id] || 0) + 1;
      });
    }
    for (const res of apptResults) {
      res?.data?.forEach((a: any) => {
        if (a.contact_id && !appointmentMap[a.contact_id]) {
          appointmentMap[a.contact_id] = { date: a.appointment_date, time: a.appointment_time };
        }
      });
    }
  }

  return data.map((o) => ({
    ...o,
    assigned_profile: o.assigned_to ? profilesMap[o.assigned_to] || null : null,
    call_center_profile: o.call_center_id ? profilesMap[o.call_center_id] || null : null,
    notes_count: notesCountMap[o.id] || 0,
    documents_count: docsCountMap[o.id] || 0,
    next_appointment: o.contact_id ? appointmentMap[o.contact_id] || null : null,
  }));
}

/*
 * Opportunità contate e caricate dal database (migrazione 20280914000013).
 *
 * Prima la pagina scaricava le opportunità 500 alla volta e si fermava a
 * 1.500: con le 17.879 del «Nuovo» di BeMade le colonne ne mostravano una
 * piccola parte e i numeri in alto erano calcolati solo su quelle. Ora:
 *   · il riepilogo (striscia + conteggio di ogni colonna) viene dal database,
 *     esatto su tutte;
 *   · ogni colonna carica le sue schede a pagine, mentre la si scorre;
 *   · filtri, ricerca e ordinamento li applica il database, sulle 17.879.
 */

/** Schede per pagina in una colonna: se ne vedono quattro o cinque alla volta. */
export const SCHEDE_PER_PAGINA_FASE = 30;
/** Righe per pagina nella vista lista. */
export const RIGHE_PER_PAGINA_LISTA = 100;

export interface RiepilogoOpportunita {
  totale: number;
  per_fase: Record<string, { n: number; valore: number }>;
  aperte: number;
  vinte: number;
  perse: number;
  abbandonate: number;
  valore_pipeline: number;
  valore_ponderato: number;
  senza_stima: number;
  valore_vinto: number;
  in_stallo: number;
  azioni_scadute: number;
}

function numero(valore: unknown): number {
  const n = Number(valore);
  return Number.isFinite(n) ? n : 0;
}

export function normalizzaRiepilogo(grezzo: any): RiepilogoOpportunita {
  const perFase: RiepilogoOpportunita["per_fase"] = {};
  for (const [faseId, v] of Object.entries(grezzo?.per_fase ?? {})) {
    perFase[faseId] = { n: numero((v as any)?.n), valore: numero((v as any)?.valore) };
  }
  return {
    totale: numero(grezzo?.totale),
    per_fase: perFase,
    aperte: numero(grezzo?.aperte),
    vinte: numero(grezzo?.vinte),
    perse: numero(grezzo?.perse),
    abbandonate: numero(grezzo?.abbandonate),
    valore_pipeline: numero(grezzo?.valore_pipeline),
    valore_ponderato: numero(grezzo?.valore_ponderato),
    senza_stima: numero(grezzo?.senza_stima),
    valore_vinto: numero(grezzo?.valore_vinto),
    in_stallo: numero(grezzo?.in_stallo),
    azioni_scadute: numero(grezzo?.azioni_scadute),
  };
}

/** Numeri della striscia e conteggio di ogni colonna, esatti su tutte le opportunità. */
export function useOpportunitySummary(pipelineId: string | null, filtri: FiltriServerOpportunita) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: queryKeys.opportunities.riepilogo(companyId, pipelineId, filtri),
    queryFn: async ({ signal }) => {
      const { data, error } = await withHeavyDatabaseRead(
        (requestSignal) => (supabase as any).rpc("opportunita_riepilogo", { p_pipeline: pipelineId, p_filtri: filtri }).abortSignal(requestSignal),
        "Conteggio opportunità",
        20_000,
        signal,
      ) as { data: unknown; error: unknown };
      if (error) throw error;
      return normalizzaRiepilogo(data);
    },
    enabled: !!companyId && !!pipelineId,
    // Mentre si scrive nella ricerca i numeri restano quelli di prima invece
    // di tornare a zero; cambiando pipeline no, sarebbero di un'altra.
    placeholderData: (precedente, queryPrecedente) =>
      !!companyId && queryPrecedente?.queryKey[2] === companyId && queryPrecedente.queryKey[3] === pipelineId ? precedente : undefined,
    retry: retryListQuery,
    staleTime: 30_000,
    gcTime: 10 * 60 * 1000,
  });
}

async function paginaOpportunita(args: {
  pipelineId: string;
  filtri: FiltriServerOpportunita;
  stageId: string | null;
  sortField: string;
  sortDir: string;
  da: number;
  quante: number;
  signal?: AbortSignal;
}): Promise<any[]> {
  const { data, error } = await withHeavyDatabaseRead(
    (requestSignal) => (supabase as any).rpc("opportunita_pagina", {
      p_pipeline: args.pipelineId,
      p_filtri: args.filtri,
      p_fase: args.stageId,
      p_ordine: args.sortField,
      p_direzione: args.sortDir,
      p_da: args.da,
      p_quante: args.quante,
    }).abortSignal(requestSignal),
    "Caricamento opportunità",
    20_000,
    args.signal,
  ) as { data: unknown; error: unknown };
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

/*
 * Prima pagina delle colonne in UNA chiamata (opportunita_kanban, migrazione
 * 20280914000014). All'apertura, e dopo ogni spostamento, le colonne visibili
 * chiedono la prima pagina nello stesso istante: sei o sette chiamate insieme
 * che sul database si mettevano in fila. Qui le richieste arrivate entro pochi
 * millisecondi, con gli stessi filtri e lo stesso ordinamento, partono insieme
 * e ognuna riceve la sua colonna.
 */
type PrimaPaginaArgs = {
  pipelineId: string; filtri: FiltriServerOpportunita;
  sortField: string; sortDir: string; stageId: string;
};
const primaPaginaColonna = creaPrimePagineCancellabili<PrimaPaginaArgs, any>(
  args => JSON.stringify([args.pipelineId, args.filtri, args.sortField, args.sortDir]),
  async (args, fasi, signal) => {
    const { data, error } = await withHeavyDatabaseRead(
      (requestSignal) => (supabase as any).rpc("opportunita_kanban", {
        p_pipeline: args.pipelineId,
        p_filtri: args.filtri,
        p_fasi: fasi,
        p_ordine: args.sortField,
        p_direzione: args.sortDir,
        p_quante: SCHEDE_PER_PAGINA_FASE,
      }).abortSignal(requestSignal),
      "Caricamento opportunità",
      20_000,
      signal,
    ) as { data: unknown; error: unknown };
    if (error) throw error;
    return (data && typeof data === "object" ? data : {}) as Record<string, any[]>;
  },
);

/** Le pagine si caricano con un «salta N»: se nel frattempo una scheda cambia
 *  colonna, la stessa può ricomparire nella pagina dopo. Si tiene la prima. */
function senzaDoppioni(righe: any[]): any[] {
  const viste = new Set<string>();
  return righe.filter((r) => {
    if (!r?.id || viste.has(r.id)) return false;
    viste.add(r.id);
    return true;
  });
}

interface PagineOpportunitaArgs {
  pipelineId: string | null;
  stageId: string | null;
  filtri: FiltriServerOpportunita;
  sortField: string;
  sortDir: string;
  enabled?: boolean;
}

/** Le schede di UNA colonna del kanban, a pagine da SCHEDE_PER_PAGINA_FASE. */
export function useStageOpportunities({ pipelineId, stageId, filtri, sortField, sortDir, enabled = true }: PagineOpportunitaArgs & { stageId: string }) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  const query = useInfiniteQuery({
    queryKey: queryKeys.opportunities.fase(companyId, pipelineId, stageId, filtri, `${sortField}:${sortDir}`),
    // La prima pagina viaggia insieme a quelle delle altre colonne; le
    // successive (scorrendo) una per volta.
    queryFn: ({ pageParam, signal }) => pageParam === 0
      ? primaPaginaColonna({ pipelineId: pipelineId!, filtri, sortField, sortDir, stageId }, signal)
      : paginaOpportunita({
        pipelineId: pipelineId!, filtri, stageId, sortField, sortDir, da: pageParam, quante: SCHEDE_PER_PAGINA_FASE, signal,
      }),
    initialPageParam: 0,
    getNextPageParam: (ultima, _tutte, ultimoDa) =>
      ultima.length === SCHEDE_PER_PAGINA_FASE ? ultimoDa + SCHEDE_PER_PAGINA_FASE : undefined,
    enabled: enabled && !!companyId && !!pipelineId,
    // Solo le schede della stessa colonna: cambiando fase si aspetta, non si
    // mostrano quelle di prima sotto un'altra intestazione.
    placeholderData: (precedenti, queryPrecedente) =>
      !!companyId && queryPrecedente?.queryKey[2] === companyId && stessaColonna(queryPrecedente.queryKey, pipelineId, stageId) ? precedenti : undefined,
    retry: retryListQuery,
    staleTime: 60_000,
    gcTime: 10 * 60 * 1000,
  });

  const opportunita = useMemo(() => senzaDoppioni(query.data?.pages.flat() ?? []), [query.data?.pages]);
  return { ...query, opportunita };
}

/** Le righe della vista lista (tutte le fasi, o una sola su mobile). */
export function useOpportunityList({ pipelineId, stageId, filtri, sortField, sortDir, enabled = true }: PagineOpportunitaArgs) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  const query = useInfiniteQuery({
    queryKey: queryKeys.opportunities.lista(companyId, pipelineId, stageId, filtri, `${sortField}:${sortDir}`),
    queryFn: ({ pageParam, signal }) => paginaOpportunita({
      pipelineId: pipelineId!, filtri, stageId, sortField, sortDir, da: pageParam, quante: RIGHE_PER_PAGINA_LISTA, signal,
    }),
    initialPageParam: 0,
    getNextPageParam: (ultima, _tutte, ultimoDa) =>
      ultima.length === RIGHE_PER_PAGINA_LISTA ? ultimoDa + RIGHE_PER_PAGINA_LISTA : undefined,
    enabled: enabled && !!companyId && !!pipelineId,
    // Solo le schede della stessa colonna: cambiando fase si aspetta, non si
    // mostrano quelle di prima sotto un'altra intestazione.
    placeholderData: (precedenti, queryPrecedente) =>
      !!companyId && queryPrecedente?.queryKey[2] === companyId && stessaColonna(queryPrecedente.queryKey, pipelineId, stageId) ? precedenti : undefined,
    retry: retryListQuery,
    staleTime: 60_000,
    gcTime: 10 * 60 * 1000,
  });

  const opportunita = useMemo(() => senzaDoppioni(query.data?.pages.flat() ?? []), [query.data?.pages]);
  return { ...query, opportunita };
}

/** Gli id di tutte le opportunità filtrate (o di una colonna): «Seleziona tutti». */
export async function idsOpportunita(pipelineId: string, filtri: FiltriServerOpportunita, stageId: string | null = null): Promise<string[]> {
  const { data, error } = await withAbortableClientTimeout(
    (signal) => (supabase as any).rpc("opportunita_ids", { p_pipeline: pipelineId, p_filtri: filtri, p_fase: stageId }).abortSignal(signal),
    "Selezione opportunità",
    20_000,
  ) as { data: unknown; error: unknown };
  if (error) throw error;
  return Array.isArray(data) ? (data as string[]) : [];
}

/** Le etichette usate nella pipeline, per il pannello Filtri (solo quando serve). */
export function useOpportunityTags(pipelineId: string | null, enabled: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: queryKeys.opportunities.etichette(companyId, pipelineId),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("opportunita_etichette" as never, { p_pipeline: pipelineId } as never).abortSignal(signal);
      if (error) throw error;
      return Array.isArray(data) ? (data as string[]) : [];
    },
    enabled: enabled && !!companyId && !!pipelineId,
    staleTime: 5 * 60 * 1000,
  });
}

/*
 * Tempo reale. Un lead che arriva da Meta o dal modulo, un collega che sposta
 * una scheda o se la assegna: la pipeline aperta si aggiorna da sola in un
 * paio di secondi, senza ricaricare la pagina.
 *
 * La riga arrivata non si incolla nella cache: colonne, ordine e conteggi li
 * decide il database (opportunita_kanban, opportunita_riepilogo) con i filtri
 * della pagina, e l'unico modo di non sbagliarli è richiederli. Costa poco
 * (misurato sul «Nuovo» di BeMade, 17.882 opportunità: circa 0,2 s tra
 * riepilogo e prime pagine), e le modifiche che arrivano insieme — il contatto,
 * l'opportunità e le automazioni di un lead, un'importazione, uno spostamento
 * in blocco — diventano una ricarica sola.
 *
 * 15/09/2026: quel «costa poco» vale a database tranquillo. Sotto sforzo
 * riepilogo e colonne arrivavano a 2-17 secondi: una ricarica ogni 3 secondi
 * poteva partire prima che finisse la precedente, e quella annullata nel
 * browser continua comunque sul database. Quel giorno due schede aperte sul
 * kanban hanno fatto più di mille chiamate in due ore, 120 delle circa 150
 * query annullate per timeout erano del kanban, e il database si è fermato due
 * volte. Ora una ricarica non parte mentre la precedente è in corso, e tra una
 * e l'altra si aspetta almeno 15 secondi, o cinque volte quanto è durata
 * l'ultima, fino a 2 minuti: un database lento riceve meno richieste, non di
 * più. La prima modifica dopo una pausa arriva comunque in un secondo.
 */

/** La scheda è tra quelle caricate per questa pipeline (a schermo o in cache)? */
function schedaCaricata(queryClient: ReturnType<typeof useQueryClient>, pipelineId: string, id: unknown): boolean {
  if (typeof id !== "string") return false;
  return queryClient.getQueriesData({ queryKey: queryKeys.opportunities.all }).some(([chiave, dati]) => {
    if (chiave[3] !== pipelineId || !dati) return false;
    const righe: any[] = (dati as any).pages ? (dati as any).pages.flat() : Array.isArray(dati) ? dati : [];
    return righe.some((r) => r?.id === id);
  });
}

export function useOpportunitiesLive(pipelineId: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!companyId || !pipelineId) return;
    let giaAgganciato = false;
    let disposed = false;
    const pipelineQuery = (q: { queryKey: readonly unknown[] }) => q.queryKey[0] === "marketing-opportunities"
      && q.queryKey[2] === companyId && q.queryKey[3] === pipelineId
      && ["riepilogo", "fase", "lista", "list", "etichette"].includes(q.queryKey[1] as string);
    const queue = createLiveRefresh({
      busy: () => queryClient.isMutating() > 0 || queryClient.isFetching({ predicate: pipelineQuery }) > 0,
      refresh: (reconcile) => queryClient.invalidateQueries({
        predicate: (q) => pipelineQuery(q) || (reconcile && q.queryKey[0] === "marketing-pipelines" && q.queryKey[2] === companyId),
      }, { cancelRefetch: false, throwOnError: true }),
    });
    const programma = () => queue.request();
    // Arriva tutta l'azienda (il tempo reale accetta un solo filtro): conta la
    // pipeline aperta, o una scheda a schermo che se ne va in un'altra pipeline.
    const rigaNuovaOCambiata = (riga: { id?: string; pipeline_id?: string } | undefined) => {
      if (riga?.pipeline_id === pipelineId || schedaCaricata(queryClient, pipelineId, riga?.id)) programma();
    };
    // Di una riga cancellata arriva solo l'id, e le cancellazioni non si possono
    // filtrare: conta solo se la scheda è tra quelle caricate.
    const rigaCancellata = (id: unknown) => {
      if (schedaCaricata(queryClient, pipelineId, id)) programma();
    };
    const tabella = { schema: "public", table: "marketing_opportunities" } as const;
    const canale = supabase
      .channel(`opportunita-live:${pipelineId}:${Math.random().toString(36).slice(2, 9)}`)
      .on("postgres_changes", { event: "INSERT", ...tabella, filter: `company_id=eq.${companyId}` },
        (p) => rigaNuovaOCambiata(p.new as { id?: string; pipeline_id?: string }))
      .on("postgres_changes", { event: "UPDATE", ...tabella, filter: `company_id=eq.${companyId}` },
        (p) => rigaNuovaOCambiata(p.new as { id?: string; pipeline_id?: string }))
      .on("postgres_changes", { event: "DELETE", ...tabella },
        (p) => rigaCancellata((p.old as { id?: string } | undefined)?.id));
    subscribeChannel(canale, "opportunita-live", {
      // Al primo aggancio i dati sono freschi; dopo una riconnessione no: quello
      // che è cambiato mentre la connessione era giù non ce l'ha mandato nessuno.
      onSubscribed: () => {
        if (disposed) return;
        if (giaAgganciato) queue.request(true);
        giaAgganciato = true;
      },
    });

    return () => {
      disposed = true;
      queue.dispose();
      void supabase.removeChannel(canale);
    };
  }, [companyId, pipelineId, queryClient]);
}

/**
 * Sposta una scheda tra le colonne nella cache, prima che il database
 * risponda: esce dalla pagina della colonna vecchia, entra in cima alla nuova,
 * e i due conteggi del riepilogo si aggiornano. Le altre cache (lista,
 * dettaglio, scheda contatto) cambiano solo la fase.
 */
function spostaSchedaNeiCache(
  queryClient: ReturnType<typeof useQueryClient>,
  id: string,
  aggiornamento: Record<string, unknown>,
) {
  const tutte = queryClient.getQueriesData({ queryKey: queryKeys.opportunities.all });
  let scheda: any = null;
  for (const [, dati] of tutte) {
    const righe: any[] = (dati as any)?.pages ? (dati as any).pages.flat() : Array.isArray(dati) ? dati : [];
    scheda = righe.find((r) => r?.id === id) ?? null;
    if (scheda) break;
  }
  const faseVecchia: string | undefined = scheda?.stage_id;
  const faseNuova = aggiornamento.stage_id as string | undefined;
  const aggiornata = scheda ? { ...scheda, ...aggiornamento } : null;
  const valore = Number(scheda?.value || 0);

  for (const [chiave, dati] of tutte) {
    if (!dati) continue;
    const tipo = chiave[1];

    if (tipo === "fase" && (dati as any).pages) {
      const faseDellaColonna = chiave[4];
      const pagine: any[][] = (dati as any).pages.map((p: any[]) => p.filter((r) => r?.id !== id));
      if (aggiornata && faseDellaColonna === faseNuova) {
        pagine[0] = [aggiornata, ...(pagine[0] ?? [])];
      }
      queryClient.setQueryData(chiave, { ...(dati as any), pages: pagine });
      continue;
    }

    if (tipo === "riepilogo") {
      if (!scheda || !faseVecchia || !faseNuova || faseVecchia === faseNuova) continue;
      const r = dati as RiepilogoOpportunita;
      const perFase = { ...r.per_fase };
      const da = perFase[faseVecchia] ?? { n: 0, valore: 0 };
      const a = perFase[faseNuova] ?? { n: 0, valore: 0 };
      perFase[faseVecchia] = { n: Math.max(0, da.n - 1), valore: da.valore - valore };
      perFase[faseNuova] = { n: a.n + 1, valore: a.valore + valore };
      queryClient.setQueryData(chiave, { ...r, per_fase: perFase });
      continue;
    }

    if ((dati as any).pages && Array.isArray((dati as any).pages)) {
      queryClient.setQueryData(chiave, {
        ...(dati as any),
        pages: (dati as any).pages.map((p: any[]) => p.map((r) => (r?.id === id ? { ...r, ...aggiornamento } : r))),
      });
    } else if (Array.isArray(dati)) {
      queryClient.setQueryData(chiave, dati.map((r: any) => (r?.id === id ? { ...r, ...aggiornamento } : r)));
    }
  }
}

/** Un filtro `in` finisce nell'URL: oltre qualche centinaio di id la
 *  richiesta viene rifiutata (414). Le modifiche in blocco vanno a blocchi. */
const BLOCCO_MODIFICHE = 200;
/** Più di mille in un colpo solo è quasi sempre un «Seleziona tutti» partito
 *  su una pipeline intera (BeMade ne ha diciottomila). */
export const MASSIMO_ELIMINAZIONE = 1000;

/**
 * «Elimina» sposta nel cestino, sempre. Fino al 17/09/2026 le opportunità
 * senza note né documenti si cancellavano per sempre, senza traccia di chi:
 * un lead BeMade arrivato la mattina è sparito così, e lo si è capito solo
 * dal registro attività del contatto.
 *
 * Qui si scrive solo deleted_at. Lo stato di prima, «abbandonata» e chi ha
 * eliminato li mette il database (trigger opportunita_cestino_stato,
 * migrazione 20280918201000), che al ripristino rimette lo stato com'era e
 * non fa ripartire le automazioni.
 */
async function scriviCestino(ids: string[], companyId: string, nelCestino: boolean, userId?: string | null) {
  const adesso = new Date().toISOString();
  // Il tipo scritto a mano perché qui `null` da solo sarebbe un tipo implicito.
  const aggiornamento: { deleted_at: string | null; deleted_by?: string | null; updated_at: string } = nelCestino
    ? { deleted_at: adesso, deleted_by: userId ?? null, updated_at: adesso }
    : { deleted_at: null, updated_at: adesso };
  for (const blocco of aBlocchi(ids, BLOCCO_MODIFICHE)) {
    const { error } = await supabase
      .from("marketing_opportunities")
      .update(aggiornamento)
      .eq("company_id", companyId)
      .in("id", blocco);
    if (error) throw error;
  }
}

function invalidaOpportunita(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
  queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
  queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
}

/** Dopo «Elimina»: dove ritrovarle, e «Annulla» per rimetterle subito. */
function avvisaCestino(queryClient: ReturnType<typeof useQueryClient>, ids: string[], companyId: string) {
  const una = ids.length === 1;
  toast.success(una ? "Opportunità spostata nel cestino" : `${ids.length.toLocaleString("it-IT")} opportunità spostate nel cestino`, {
    description: `${una ? "La" : "Le"} ritrovi in Opportunità → Altre azioni → Cestino.`,
    duration: 8000,
    action: {
      label: "Annulla",
      // Una funzione e non una mutation: il dettaglio che ha eliminato si è
      // già chiuso quando si preme «Annulla».
      onClick: () => {
        void scriviCestino(ids, companyId, false)
          .then(() => {
            invalidaOpportunita(queryClient);
            toast.success(una ? "Opportunità ripristinata" : `${ids.length.toLocaleString("it-IT")} opportunità ripristinate`);
          })
          .catch((e) => toast.error(userErrorMessage(e, "Ripristino non riuscito: riprova dal cestino")));
      },
    },
  });
}

export function useCreateOpportunity() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: {
      contact_id: string;
      pipeline_id: string;
      stage_id: string;
      name: string;
      value?: number;
      status?: string;
      source?: string;
      assigned_to?: string;
      follower_id?: string;
      call_center_id?: string;
      company_name?: string;
      notes?: string;
    }) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per creare opportunità");
      validateOpportunityPayload(data);
      const { data: result, error } = await supabase.from("marketing_opportunities").insert({
        ...data,
        name: data.name.trim(),
        company_id: companyId,
        value: Number(data.value || 0),
        status: data.status || "open",
      }).select("id").single();
      if (error) throw error;
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });

    },
    onError: (e: any) => toast.error(e.message),
  });
}

export function useUpdateOpportunity() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async ({ id, statoAtteso, faseAttesa, aggiornamentoAtteso, baseAttesa, ...data }: { id: string; [key: string]: any }) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per modificare opportunità");
      validateOpportunityPayload(data);
      return salvaOpportunita({ ...baseAttesa, updated_at: aggiornamentoAtteso }, data, async versione => {
        let richiesta = supabase.from("marketing_opportunities")
          .update({ ...data, updated_at: new Date().toISOString() })
          .eq("id", id).eq("company_id", companyId).is("deleted_at", null)
          .eq("updated_at", versione);
        if (statoAtteso) richiesta = richiesta.eq("status", statoAtteso);
        if (faseAttesa) richiesta = richiesta.eq("stage_id", faseAttesa);
        const { data: riga, error } = await richiesta.select("id,updated_at").maybeSingle();
        if (error) throw error;
        return riga;
      }, async colonne => {
        const { data: riga, error } = await supabase.from("marketing_opportunities")
          .select(colonne.join(",")).eq("id", id).eq("company_id", companyId).is("deleted_at", null)
          .maybeSingle();
        if (error) throw error;
        return riga as unknown as Record<string, unknown> | null;
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
    },
    onError: (e: any) => toast.error(e.message),
  });
}

export function useUpdateOpportunityStage() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async ({ id, stage_id, pipeline_id, auto_status, perdita }: {
      id: string; stage_id: string;
      /** Spostamento in un'ALTRA pipeline: la fase da sola non basta, l'opportunità
       *  resterebbe agganciata alla pipeline vecchia e sparirebbe da entrambe. */
      pipeline_id?: string;
      auto_status?: string;
      /** Compilato quando il drag finisce su una fase persa: il motivo
       *  viaggia nella stessa update dello spostamento. */
      perdita?: { categoria: string; dettaglio: string | null; concorrente: string | null };
    }) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per spostare opportunità");
      validateOpportunityPayload(pipeline_id ? { stage_id, pipeline_id } : { stage_id });
      const updateData: any = { stage_id };
      if (pipeline_id) updateData.pipeline_id = pipeline_id;
      if (auto_status) {
        updateData.status = auto_status;
      }
      if (perdita) {
        updateData.lost_reason_category = perdita.categoria;
        updateData.lost_reason = perdita.dettaglio;
        // Colonna legacy: automazioni e report vecchi leggono questa.
        updateData.loss_reason = perdita.dettaglio;
        updateData.competitor_won = perdita.concorrente;
      }

      // `.select()` non è un lusso: senza, un aggiornamento che non tocca
      // NESSUNA riga (permessi, scheda spostata da un collega, id vecchio in
      // una pagina aperta da ore) tornava «riuscito», la scheda restava nella
      // colonna nuova per un attimo e poi rimbalzava indietro al primo
      // ricaricamento — senza che nessuno dicesse niente (BeMade, 18/09).
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .update({ ...updateData, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", companyId)
        .select("id, stage_id");
      if (error) throw error;
      const riga = (data ?? [])[0] as { stage_id?: string } | undefined;
      if (!riga || riga.stage_id !== stage_id) {
        throw new Error("La scheda non si è spostata: ricarica la pagina e riprova.");
      }
    },
    onMutate: async ({ id, stage_id, pipeline_id, auto_status }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.opportunities.all });

      const previousData = queryClient.getQueriesData({ queryKey: queryKeys.opportunities.all });
      const now = new Date().toISOString();

      // La scheda passa subito nella colonna nuova (e i conteggi con lei):
      // ogni colonna ha la sua cache, cambiare solo stage_id non bastava più.
      spostaSchedaNeiCache(queryClient, id, {
        stage_id,
        stage_changed_at: now,
        updated_at: now,
        ...(pipeline_id ? { pipeline_id } : {}),
        ...(auto_status ? { status: auto_status } : {}),
      });

      return { previousData };
    },
    onError: (e: any, _vars, context) => {
      if (context?.previousData) {
        context.previousData.forEach(([queryKey, data]: any) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
      toast.error(e.message);
    },
    onSuccess: (_data, vars) => {
      // Il drag verso una fase "persa" imposta lo status senza chiedere il
      // motivo (gli altri percorsi lo esigono): non inventiamo dati, ma
      // ricordiamo all'utente di completarlo — i report motivi-perdita
      // dipendono da lost_reason_category.
      if (vars.auto_status === "lost" && !vars.perdita) {
        toast.info("Opportunità segnata come persa: aggiungi il motivo dal dettaglio", { duration: 6000 });
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
    },
  });
}

export function useDeleteOpportunity() {
  const queryClient = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per eliminare opportunità");
      await scriviCestino([id], companyId, true, user?.id);
      return { ids: [id], companyId };
    },
    onSuccess: ({ ids, companyId: azienda }) => {
      invalidaOpportunita(queryClient);
      avvisaCestino(queryClient, ids, azienda);
    },
    // Il fallback tiene i messaggi scritti qui sopra, gia' in italiano.
    onError: (e: any) => toast.error(userErrorMessage(e, e?.message)),
  });
}

export function useRipristinaOpportunita() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per ripristinare opportunità");
      await scriviCestino(ids, companyId, false);
      return ids.length;
    },
    onSuccess: (quante) => {
      invalidaOpportunita(queryClient);
      toast.success(quante === 1 ? "Opportunità ripristinata" : `${quante.toLocaleString("it-IT")} opportunità ripristinate`, {
        description: "Torna nella sua fase, con lo stato che aveva.",
      });
    },
    onError: (e: any) => toast.error(userErrorMessage(e, e?.message)),
  });
}

export function useOpportunitaCestino(enabled: boolean) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: queryKeys.opportunities.cestino(companyId),
    enabled: enabled && !!companyId,
    queryFn: async ({ signal }): Promise<OpportunitaNelCestino[]> => {
      const { data, error } = await withAbortableClientTimeout(
        (requestSignal) => supabase
          .from("marketing_opportunities")
          .select("id, name, value, deleted_at, deleted_by, marketing_contacts(first_name, last_name, company_name), marketing_pipelines(name), marketing_pipeline_stages(name)")
          .eq("company_id", companyId!)
          .not("deleted_at", "is", null)
          .order("deleted_at", { ascending: false })
          .limit(LIMITE_CESTINO).abortSignal(requestSignal),
        "Caricamento cestino opportunità",
        undefined,
        signal,
      );
      if (error) throw error;
      const righe = (data || []) as unknown as RigaCestinoGrezza[];

      // Chi ha eliminato: senza nome resta «un utente», il cestino si apre lo stesso.
      const idAutori = [...new Set(righe.map((r) => r.deleted_by).filter((id): id is string => !!id))];
      const autori: Record<string, string> = {};
      if (idAutori.length > 0) {
        const { data: profili } = await supabase
          .from("profiles")
          .select("id, first_name, last_name")
          .in("id", idAutori);
        (profili || []).forEach((p) => {
          const nome = [p.first_name, p.last_name].map((s) => s?.trim()).filter(Boolean).join(" ");
          if (nome) autori[p.id] = nome;
        });
      }
      return righe.map((r) => rigaCestino(r, autori));
    },
  });
}

/**
 * `aziendaDellOpportunita`: chi apre una scheda dall'hub amministrativo vede opportunità di un'altra azienda
 * (i lead di un cliente): i nomi da assegnare sono quelli di QUELL'azienda, non dell'azienda in cui si è entrati.
 * Senza, vale l'azienda in uso, come sempre.
 */
export function useCompanyStaff(aziendaDellOpportunita?: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = aziendaDellOpportunita || effectiveCompany?.id;
  const staffQuery = useCompanyStaffUsers(companyId, "all");

  const data = useMemo(
    () => (staffQuery.data || []).map((p) => ({
      id: p.id,
      name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
      roles: p.roles || [],
    })),
    [staffQuery.data]
  );

  return { ...staffQuery, data };
}

/**
 * Returns i VENDITORI assegnabili alle opportunità (campo "Venditore").
 * Serve il ruolo salesperson, anche aggiuntivo: un titolare che vende attiva
 * «Anche Venditore». Il solo ruolo amministrativo non assegna attività commerciali.
 * ESCLUDE chi è SOLO call center: il CC resta selezionabile nel suo campo
 * dedicato (useCompanyCallCenterUsers), ma non è un "venditore che chiude".
 */
export function useCompanySalespeople(aziendaDellOpportunita?: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = aziendaDellOpportunita || effectiveCompany?.id;
  const staffQuery = useCompanyStaffUsers(companyId, "sales");

  const data = useMemo(
    () =>
      (staffQuery.data || [])
        .filter((p) => p.roles?.includes("salesperson"))
        .map((p) => ({
          id: p.id,
          name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
          source: p.roles?.includes("salesperson") ? "role" : "area",
        })),
    [staffQuery.data]
  );

  return { ...staffQuery, data };
}

/**
 * Returns call center users for the company.
 * Same cascade strategy as salespeople but for role='call_center'.
 */
export function useCompanyCallCenterUsers(aziendaDellOpportunita?: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = aziendaDellOpportunita || effectiveCompany?.id;
  const staffQuery = useCompanyStaffUsers(companyId, "sales");

  const data = useMemo(
    () => (staffQuery.data || [])
      .filter((p) => !p.roles?.length || p.roles.includes("call_center") || p.roles.includes("company_admin") || p.roles.includes("super_admin"))
      .map((p) => ({
        id: p.id,
        name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
        source: p.roles?.includes("call_center") ? "role" : "area",
      })),
    [staffQuery.data]
  );

  return { ...staffQuery, data };
}

/** Returns company staff filtered by area (cantiere, commerciale, amministrazione, tecnico) */
export function useCompanyStaffByArea(area?: string | string[]) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const areas = area ? (Array.isArray(area) ? area : [area]) : null;

  return useQuery({
    queryKey: ["company-staff-by-area", companyId, areas],
    queryFn: async () => {
      if (!companyId) return [];
      let query = supabase
        .from("employees")
        .select("id, first_name, last_name, role_type, area")
        .eq("company_id", companyId)
        .eq("is_active", true);

      if (areas && areas.length > 0) {
        query = query.in("area", areas);
      }

      const { data, error } = await query.order("last_name");
      if (error) {
        // Fallback if area column doesn't exist yet
        const { data: fallback } = await supabase
          .from("employees")
          .select("id, first_name, last_name, role_type")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .order("last_name");
        return (fallback || []).map((e: any) => ({
          id: e.id,
          firstName: e.first_name,
          lastName: e.last_name,
          name: `${e.first_name || ""} ${e.last_name || ""}`.trim(),
          area: e.role_type === "staff_interno" ? "amministrazione" : "cantiere",
          roleType: e.role_type,
        }));
      }

      return (data || []).map((e: any) => ({
        id: e.id,
        firstName: e.first_name,
        lastName: e.last_name,
        name: `${e.first_name || ""} ${e.last_name || ""}`.trim(),
        area: e.area || (e.role_type === "staff_interno" ? "amministrazione" : "cantiere"),
        roleType: e.role_type,
      }));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useOpportunityNotes(opportunityId: string | null, contactId?: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: queryKeys.marketingContacts.notes(contactId, opportunityId),
    queryFn: async () => {
      if (!contactId) {
        // Fallback: only notes linked to this opportunity
        const { data, error } = await supabase
          .from("marketing_contact_notes")
          .select("*, profiles!fk_notes_created_by(first_name, last_name)")
          .eq("company_id", companyId!)
          .eq("opportunity_id", opportunityId!)
          .eq("automatica", false)
          .order("created_at", { ascending: false });
        if (error) throw error;
        return data;
      }
      // Get all notes for the contact (both generic and opportunity-specific)
      const { data, error } = await supabase
        .from("marketing_contact_notes")
        .select("*, profiles!fk_notes_created_by(first_name, last_name)")
        .eq("company_id", companyId!)
        .eq("contact_id", contactId)
        .eq("automatica", false)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    // Il popup del preventivo legge anche con il solo contatto, senza opportunità.
    enabled: !!(opportunityId || contactId) && !!companyId,
  });
}

/** `erroreSulPosto`: chi salva mostra l'errore accanto al campo, quindi niente avvisi a comparsa. */
export function useAddOpportunityNote(opzioni?: { erroreSulPosto?: boolean }) {
  const queryClient = useQueryClient();
  const { effectiveCompany, user } = useAuth();

  return useMutation({
    mutationFn: async ({ opportunityId, contactId, content }: { opportunityId: string | null; contactId: string; content: string }) => {
      const { error } = await supabase.from("marketing_contact_notes").insert({
        contact_id: contactId,
        opportunity_id: opportunityId,
        company_id: effectiveCompany!.id,
        content,
        created_by: user!.id,
      });
      if (error) throw error;
    },
    onSuccess: (_, { contactId }) => {
      for (const registro of ["reg-notes", "reg-activities"]) {
        void queryClient.invalidateQueries({ queryKey: [registro, effectiveCompany?.id, contactId] });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      toast.success("Nota aggiunta");
    },
    meta: opzioni?.erroreSulPosto ? { silent: true } : undefined,
    onError: (e: any) => { if (!opzioni?.erroreSulPosto) toast.error(e.message); },
  });
}

export function useBulkUpdateOpportunities() {
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async ({ ids, data }: { ids: string[]; data: Record<string, any> }) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per modificare opportunità");
      if (ids.length === 0) return;
      validateOpportunityPayload(data);
      // A blocchi: con «Seleziona tutti» gli id possono essere migliaia, e in
      // un'unica richiesta l'indirizzo diventava troppo lungo.
      const aggiornamento = { ...data, updated_at: new Date().toISOString() };
      for (const blocco of aBlocchi(ids, BLOCCO_MODIFICHE)) {
        const { error } = await supabase
          .from("marketing_opportunities")
          .update(aggiornamento)
          .eq("company_id", companyId)
          .in("id", blocco);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
      toast.success("Opportunità aggiornate");
    },
    onError: (e: any) => toast.error(e.message),
  });
}

/** Aggiunge o rimuove etichette in blocco senza sovrascrivere quelle esistenti
 *  (append/remove atomico lato DB via RPC company-scoped). */
export function useBulkTagOpportunities() {
  const queryClient = useQueryClient();
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async ({ ids, tags, mode }: { ids: string[]; tags: string[]; mode: "add" | "remove" }) => {
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per modificare opportunità");
      if (ids.length === 0 || tags.length === 0) return;
      const { error } = await (supabase as any).rpc("bulk_tag_opportunities", {
        p_ids: ids,
        p_tags: tags,
        p_mode: mode,
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
      toast.success(vars.mode === "add" ? "Etichette aggiunte" : "Etichette rimosse");
    },
    onError: (e: any) => toast.error(e.message),
  });
}

export function useBulkDeleteOpportunities() {
  const queryClient = useQueryClient();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();

  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!canEditOpportunities(permissions)) throw new Error("Non hai i permessi per eliminare opportunità");
      if (ids.length > MASSIMO_ELIMINAZIONE) {
        throw new Error(`Si possono eliminare al massimo ${MASSIMO_ELIMINAZIONE.toLocaleString("it-IT")} opportunità alla volta: restringi la selezione con i filtri.`);
      }
      // Come l'eliminazione singola: nel cestino, con note e documenti al loro posto.
      if (ids.length > 0) await scriviCestino(ids, companyId, true, user?.id);
      return { ids, companyId };
    },
    onSuccess: ({ ids, companyId: azienda }) => {
      invalidaOpportunita(queryClient);
      if (ids.length > 0) avvisaCestino(queryClient, ids, azienda);
    },
    onError: (e: any) => toast.error(userErrorMessage(e, e?.message)),
  });
}
