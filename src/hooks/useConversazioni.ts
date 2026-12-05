import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { chiaveDettaglio, type DettaglioInvio } from "@/lib/conversazioni/presentazione";
import { createLiveRefresh } from "@/lib/realtime/createLiveRefresh";
import { subscribeChannel } from "@/lib/realtime/subscribeChannel";

export type CanaleConversazione = "email" | "sms" | "whatsapp" | "nota" | "instagram" | "messenger";
export type DirezioneMessaggio = "in" | "out";
export type EntitaTipo = "contatto" | "cliente";

/** Riga della sidebar (1 per entità) — output di conversazioni_lista(). */
export interface ConversazioneListItem {
  entita_tipo: EntitaTipo;
  entita_id: string;
  nome: string | null;
  email: string | null;
  telefono: string | null;
  ultimo_ts: string | null;
  ultimo_canale: CanaleConversazione | null;
  ultimo_direzione: DirezioneMessaggio | null;
  anteprima: string | null;
  non_letti: number;
  totale_messaggi: number;
  stato: string;
  assegnato_a: string | null;
}

/** Messaggio della timeline — output di conversazione_timeline(). */
export interface ConversazioneMessaggio {
  canale: CanaleConversazione;
  direzione: DirezioneMessaggio;
  controparte: string | null;
  oggetto: string | null;
  testo: string | null;
  media_url: string | null;
  mittente?:string|null;
  destinatario?:string|null;
  fileAllegati?:import("@/lib/conversazioni/allegati").AllegatoConversazione[];
  ts: string;
  ref_tabella: string;
  ref_id: string;
}

// Le RPC conversazioni_lista / conversazione_timeline non sono ancora nei tipi
// generati (migration 20270704000000 da applicare + tipi da rigenerare). Wrapper
// tipato per evitare `any` mantenendo i risultati type-safe.
type RpcResult<T> = { data: T | null; error: { message: string } | null };
function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<RpcResult<T>> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (
    f: string,
    a: Record<string, unknown>,
  ) => Promise<RpcResult<T>>;
  return rpc(fn, args);
}

/**
 * Lista conversazioni dell'azienda (sidebar inbox) — contatti + clienti.
 * Le ricariche (tempo reale, giro ogni 25 secondi, ritorno sulla scheda) le
 * decide useConversazioniTempoReale, una alla volta.
 */
export function useConversazioniList(companyId: string | null | undefined) {
  const access=useWhatsAppAccess();
  return useQuery<ConversazioneListItem[]>({
    queryKey: ["conversazioni-lista", companyId, access.key],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await callRpc<ConversazioneListItem[]>("conversazioni_lista", {
        p_company_id: companyId,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** Timeline unificata di una singola entità (contatto|cliente). */
export function useConversazioneTimeline(
  entitaTipo: EntitaTipo | null | undefined,
  entitaId: string | null | undefined,
) {
  const access=useWhatsAppAccess();
  return useQuery<ConversazioneMessaggio[]>({
    queryKey: ["conversazione-timeline", entitaTipo, entitaId, access.key],
    enabled: !!entitaTipo && !!entitaId,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!entitaTipo || !entitaId) return [];
      const { data, error } = await callRpc<ConversazioneMessaggio[]>("conversazione_timeline", {
        p_entita_tipo: entitaTipo,
        p_entita_id: entitaId,
      });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
}

/** Ogni quanto si rilegge la lista anche senza eventi: email, SMS e social non arrivano dal tempo reale. */
export const CONVERSAZIONI_GIRO_MS = 25_000;

/**
 * Inbox viva: tempo reale più un giro ogni 25 secondi, una ricarica alla volta.
 *
 * L'08/10/2026 un solo browser sulla lista conversazioni ha fatto 808 richieste
 * e 298 secondi di database in 20 minuti, con 73 conversazioni_lista annullate
 * per timeout: ogni evento (un WhatsApp nuovo, ogni passaggio della consegna,
 * una conversazione segnata letta) faceva ripartire lista e filo, e la
 * richiesta annullata nel browser continuava sul database. Ora gli eventi
 * passano dalla coda comune (createLiveRefresh), come contatti e opportunità:
 *  - una raffica di eventi diventa una ricarica sola, dopo un secondo;
 *  - non ne parte una mentre la precedente è in corso, e non si annullano le
 *    richieste già partite (cancelRefetch: false);
 *  - tra una e l'altra almeno 15 secondi, o cinque volte quanto è durata
 *    l'ultima, fino a 2 minuti: un database lento riceve meno richieste;
 *  - con la scheda nascosta nessuna richiesta, si rilegge al ritorno.
 * Il filo aperto si rilegge solo se nel frattempo è arrivato un evento: un
 * evento lo segna da rileggere, la coda lo ricarica insieme alla lista (e al
 * ritorno sulla scheda lo ricarica la sua query, che non è più fresca).
 */
export function useConversazioniTempoReale(companyId: string | null | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!companyId) return;
    const lista = ["conversazioni-lista", companyId];
    const filo = ["conversazione-timeline"];
    const queue = createLiveRefresh({
      heartbeat: CONVERSAZIONI_GIRO_MS,
      busy: () => qc.isFetching({ queryKey: lista }) > 0 || qc.isFetching({ queryKey: filo }) > 0,
      refresh: () => Promise.all([
        qc.invalidateQueries({ queryKey: lista }, { cancelRefetch: false }),
        qc.refetchQueries(
          { queryKey: filo, type: "active", predicate: (q) => q.state.isInvalidated },
          { cancelRefetch: false },
        ),
      ]),
    });
    const evento = () => {
      void qc.invalidateQueries({ queryKey: filo, refetchType: "none" });
      queue.request();
    };
    let agganciato = false;
    let disposed = false;
    const canale = supabase
      .channel(`conversazioni-inbox-${companyId}-${Math.random().toString(36).slice(2, 9)}`)
      // Stato, assegnazione e letture fatti dagli altri operatori.
      .on("postgres_changes", { event: "*", schema: "public", table: "conversazioni", filter: `company_id=eq.${companyId}` }, evento)
      // messaging_messages non ha company_id da filtrare: per quale azienda sia
      // lo sa solo la conversazione, e la lista si rilegge comunque con calma.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messaging_messages" }, evento)
      // WhatsApp dei numeri collegati a Meta: messaggi nei due sensi ed esito
      // della consegna (whatsapp_messages è nel tempo reale dal 24/09/2026).
      .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_messages", filter: `company_id=eq.${companyId}` }, evento);
    subscribeChannel(canale, "conversazioni-inbox", {
      // Dopo una riconnessione, quello che è cambiato intanto non l'ha mandato nessuno.
      onSubscribed: () => {
        if (disposed) return;
        if (agganciato) queue.request(true);
        agganciato = true;
      },
    });
    return () => {
      disposed = true;
      queue.dispose();
      void supabase.removeChannel(canale);
    };
  }, [companyId, qc]);
}

/** Da quale numero/indirizzo è partito ogni messaggio (RPC conversazione_dettagli_invio). */
export function useConversazioneDettagli(
  entitaTipo: EntitaTipo | null | undefined,
  entitaId: string | null | undefined,
) {
  return useQuery<Map<string, DettaglioInvio>>({
    queryKey: ["conversazione-dettagli", entitaTipo, entitaId],
    enabled: entitaTipo === "contatto" && !!entitaId,
    staleTime: 15_000,
    queryFn: async () => {
      // I dettagli arricchiscono la chat: se la funzione non è ancora sul database
      // la chat si vede lo stesso, senza il «da → a».
      const { data, error } = await callRpc<DettaglioInvio[]>("conversazione_dettagli_invio", {
        p_entita_tipo: entitaTipo,
        p_entita_id: entitaId,
      });
      const mappa = new Map<string, DettaglioInvio>();
      if (error) return mappa;
      for (const d of data ?? []) mappa.set(chiaveDettaglio(d.ref_tabella, d.ref_id), d);
      return mappa;
    },
  });
}

export type ConversazioneStato = "aperta" | "in_attesa" | "chiusa";

interface OverlayArgs {
  entitaTipo: EntitaTipo;
  entitaId: string;
  patch: {
    last_read_at?: string;
    stato?: ConversazioneStato;
    assegnato_a?: string | null;
    // Pausa dell'agente WhatsApp in questa conversazione (25/09/2026).
    bot_in_pausa?: boolean;
    bot_in_pausa_motivo?: string | null;
    bot_in_pausa_il?: string | null;
  };
}

/**
 * Mutation sull'overlay di stato `conversazioni` (segna-letto / stato / assegnazione).
 * La tabella ha già stato/assegnato_a/last_read_at ma finora nessuno ci scriveva
 * (overlay dormiente). La policy RLS `conversazioni_company_rw` permette l'upsert
 * lato client → nessuna RPC/migration necessaria. onConflict sull'unique
 * (company_id, entita_tipo, entita_id).
 */
export function useConversazioneOverlay(companyId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ entitaTipo, entitaId, patch }: OverlayArgs) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("conversazioni")
        .upsert(
          {
            company_id: companyId,
            entita_tipo: entitaTipo,
            entita_id: entitaId,
            ...patch,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "company_id,entita_tipo,entita_id" },
        );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conversazioni-lista", companyId] });
      qc.invalidateQueries({ queryKey: ["conversazione-assistente", companyId] });
    },
  });
}

/**
 * L'agente WhatsApp risponde in questa conversazione, o è in pausa perché la
 * segue una persona (25/09/2026)? `haAgente` dice se l'azienda ha un numero
 * collegato a un agente: senza, il pulsante non serve e non si mostra.
 */
export function useAssistenteConversazione(
  companyId: string | null | undefined,
  entitaTipo: EntitaTipo | null,
  entitaId: string | null,
) {
  return useQuery({
    queryKey: ["conversazione-assistente", companyId, entitaTipo, entitaId],
    enabled: !!companyId && !!entitaTipo && !!entitaId,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [{ data: numeri }, { data: conv }] = await Promise.all([
        db.from("ai_whatsapp_numbers").select("id").eq("company_id", companyId).not("agent_id", "is", null).is("deleted_at", null).limit(1),
        db.from("conversazioni").select("bot_in_pausa, bot_in_pausa_motivo")
          .eq("company_id", companyId).eq("entita_tipo", entitaTipo).eq("entita_id", entitaId).maybeSingle(),
      ]);
      return {
        haAgente: Array.isArray(numeri) && numeri.length > 0,
        inPausa: !!conv?.bot_in_pausa,
        motivo: (conv?.bot_in_pausa_motivo as string | null) ?? null,
      };
    },
  });
}

/**
 * Ricerca nel CONTENUTO dei messaggi (RPC conversazioni_cerca). DEGRADO AUTOMATICO:
 * se l'RPC non è ancora deployata su prod ritorna `{ available: false }` → l'inbox
 * ricade sulla ricerca client-side senza errori. Ritorna l'insieme delle chiavi
 * entità che combaciano (`entita_tipo:entita_id`).
 */
export function useConversazioniCerca(companyId: string | null | undefined, query: string) {
  const q = (query ?? "").trim();
  return useQuery<{ available: boolean; keys: Set<string> }>({
    queryKey: ["conversazioni-cerca", companyId, q],
    enabled: !!companyId && q.length >= 2,
    staleTime: 10_000,
    queryFn: async () => {
      const { data, error } = await callRpc<Array<{ entita_tipo: string; entita_id: string }>>(
        "conversazioni_cerca",
        { p_company_id: companyId, p_query: q },
      );
      if (error) {
        const msg = (error.message || "").toLowerCase();
        // RPC non ancora presente su prod (modalità locale) → degrada silenziosamente.
        if (
          msg.includes("does not exist") ||
          msg.includes("could not find") ||
          msg.includes("schema cache") ||
          msg.includes("conversazioni_cerca") ||
          msg.includes("404")
        ) {
          return { available: false, keys: new Set<string>() };
        }
        throw new Error(error.message);
      }
      return {
        available: true,
        keys: new Set((data ?? []).map((r) => `${r.entita_tipo}:${r.entita_id}`)),
      };
    },
  });
}
