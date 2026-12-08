import {useEmailCleanupAccess} from "@/hooks/useEmailCleanupAccess";
import {emailCleanupOverview,emailCleanupCommand} from "./cleanupAuthorization";
import {useEmailRulesAccess} from "@/hooks/useEmailRulesAccess";
import {listEmailSequences,commandEmailSequence,emailLearning} from "./sequenceAuthorization";
import {useEmailConfirmationAccess} from "@/hooks/useEmailConfirmationAccess";
import {listEmailConfirmations,setEmailConfirmationStatus,commitEmailConfirmation,discardEmailConfirmations,countEmailConfirmations} from "./confirmationAuthorization";
import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * MP-EMAIL-AI-01 — Hooks React per chiamare le edge function della cascata.
 *
 *   useGenerateAiDraft  → chiama L4 (Sonnet bozza on-demand)
 *   useReclassifyEmail  → chiama RPC reclassify_email_manuale (feedback loop)
 *   useL1Backfill       → chiama email-ai-l1-classify mode=backfill (admin only)
 */

import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { toast } from "sonner";
import { messaggioErrore, testoGrezzoErrore } from "@/lib/messaggioErrore";
import { segnalaBloccoDaRisposta } from "@/lib/creditoEsaurito";
import type { EmailCategoria, EntitaTipo } from "./types";
import { LIMITE_ELENCO, TIPO_ALTRO } from "./documentiDaConfermare";

const FN_BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1`;

// ─── L4 — Genera bozza risposta (MP-EMAIL-AI-02) ──────────────────────────────

export interface DraftVariante {
  etichetta: string; // "Secca" | "Diplomatica" | "Operativa" | ...
  corpo: string;
}

export interface DraftResponse {
  ok: boolean;
  email_id: string;
  categoria: string;
  playbook_used?: string;
  /** Oggetto della risposta (null se no_reply). */
  oggetto: string | null;
  /** 1-2 varianti editabili. Vuoto se no_reply. */
  varianti: DraftVariante[];
  /** Descrizioni dei dati da completare prima dell'invio (placeholder [DA VERIFICARE]). */
  dati_mancanti: string[];
  /** true per categorie che non richiedono risposta (newsletter/social/notifica/spam). */
  no_reply?: boolean;
  message?: string;
  entity_context_used?: boolean;
  thread_context_used?: boolean;
  elapsed_ms?: number;
  model?: string;
  anthropic_usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

export function useGenerateAiDraft() {
  const canAct = useNativeEmailAction("email_operativa.11");
  return useMutation({
    mutationFn: async (email_id: string): Promise<DraftResponse> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");

      const res = await fetch(`${FN_BASE}/email-ai-l4-draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email_id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      return json as DraftResponse;
    },
    onError: (e) => {
      toast.error("Errore generazione bozza", {
        description: messaggioErrore(e),
      });
    },
  });
}

// ─── Feedback loop — sposta email in altra categoria + aggiorna mittente ─────

export interface ReclassifyInput {
  email_id: string;
  categoria: EmailCategoria;
  entita_tipo?: EntitaTipo | null;
  entita_id?: string | null;
}

export function useReclassifyEmail() {
  const canAct = useNativeEmailAction("email_operativa.11");
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ReclassifyInput) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { error } = await (supabase.rpc as any)("reclassify_email_manuale", {
        p_email_id: input.email_id,
        p_categoria: input.categoria,
        p_entita_tipo: input.entita_tipo ?? null,
        p_entita_id: input.entita_id ?? null,
      });
      if (error) throw error;
      return { ok: true };
    },
    onSuccess: () => {
      // Invalida liste email + thread
      queryClient.invalidateQueries({ queryKey: ["email-inbox"] });
      queryClient.invalidateQueries({ queryKey: ["email-threads"] });
      queryClient.invalidateQueries({ queryKey: ["v_email_inbox_classified"] });
      toast.success("Email riclassificata. Il mittente è stato memorizzato.");
    },
    onError: (e) => {
      toast.error("Errore riclassificazione", {
        description: messaggioErrore(e),
      });
    },
  });
}

// ─── MP-EMAIL-AI-03 — Feedback loop: 5 eventi di apprendimento ────────────────

export type EventoCorrezione = "sposta" | "associa" | "conferma" | "spam" | "annulla";

export interface RegistraCorrezioneInput {
  email_id: string;
  evento: EventoCorrezione;
  categoria?: EmailCategoria | null;
  entita_tipo?: EntitaTipo | null;
  entita_id?: string | null;
}

/**
 * Registra una correzione manuale (RPC registra_correzione_email).
 * Scrive audit immutabile + aggiorna mittenti_noti + email. Idempotente.
 * Effetto: la quota gestita da L1 sale nel tempo → costo medio scende.
 */
export function useRegistraCorrezione() {
  const canAct = useNativeEmailAction("email_operativa.11");
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RegistraCorrezioneInput) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data, error } = await (supabase.rpc as any)("registra_correzione_email", {
        p_email_id: input.email_id,
        p_evento: input.evento,
        p_categoria: input.categoria ?? null,
        p_entita_tipo: input.entita_tipo ?? null,
        p_entita_id: input.entita_id ?? null,
      });
      if (error) throw error;
      return data as { ok: boolean; evento: string; mittente: string };
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["email-inbox"] });
      queryClient.invalidateQueries({ queryKey: ["email-threads"] });
      queryClient.invalidateQueries({ queryKey: ["email-learning-dashboard"] });
      const msg: Record<EventoCorrezione, string> = {
        sposta: "Categoria aggiornata. Il mittente è stato memorizzato.",
        associa: "Entità collegata. Memorizzato per le prossime email.",
        conferma: "Classificazione confermata.",
        spam: "Mittente messo in blacklist spam.",
        annulla: "Etichetta rimossa. Email rimessa tra quelle da rivedere.",
      };
      toast.success(msg[vars.evento] ?? "Correzione registrata.");
    },
    onError: (e) => {
      toast.error("Errore correzione", { description: messaggioErrore(e) });
    },
  });
}

// ─── MP-EMAIL-AI-03 — Dashboard apprendimento (north star L1%) ────────────────

export interface LearningDashboard {
  north_star_l1_perc: number;
  totale: number;
  da_regola: number;
  da_haiku: number;
  da_manuale: number;
  da_rivedere: number;
  serie: Array<{ giorno: string; totale: number; da_regola: number; da_haiku: number; da_manuale: number }>;
  mittenti_appresi: number;
  blacklist_count: number;
}

export function useEmailLearningDashboard(days = 30) {
  const access=useEmailRulesAccess();
  return useQuery({
    queryKey: ["email-learning-dashboard", days, access.key],
    enabled: access.allowed,
    queryFn: async (): Promise<LearningDashboard> => {
      if(access.positive)return await emailLearning(access.company,days) as unknown as LearningDashboard;
      const { data, error } = await (supabase.rpc as any)("email_learning_dashboard", { p_days: days });
      if (error) throw error;
      return (data ?? {}) as LearningDashboard;
    },
    staleTime: 5 * 60 * 1000,
  });
}

// ─── Backfill L1 — admin only ─────────────────────────────────────────────────

export interface L1BackfillResult {
  processed: number;
  l1_hits: number;
  l1_misses: number;
  perc_l1: number;
  dry_run?: boolean;
}

export function useL1Backfill() {
  return useMutation({
    mutationFn: async (opts: { company_id?: string; limit?: number; dry_run?: boolean }): Promise<L1BackfillResult> => {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");

      const res = await fetch(`${FN_BASE}/email-ai-l1-classify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: "backfill", ...opts }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      return json as L1BackfillResult;
    },
  });
}

// ─── MP-EMAIL-AI-05 — CRUD regole instradamento ──────────────────────────────

import type { Condizione, Azione } from "./rules-engine";

export interface EmailRegola {
  id: string;
  nome: string;
  origine: "manuale" | "auto";
  stato: "attiva" | "in_approvazione" | "disattivata" | "rifiutata";
  priorita: number;
  combinatore: "AND" | "OR";
  condizioni: Condizione[];
  azioni: Azione[];
  match_count: number;
  ultimo_match_at: string | null;
  created_at: string;
}

export function useEmailRegole() {
  const access=useEmailRulesAccess();
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["email-regole", companyId, access.key],
    enabled: access.allowed && !!companyId,
    queryFn: async (): Promise<EmailRegola[]> => {
      const { data, error } = await (supabase as any)
        .from("email_regole")
        .select("*")
        // Solo QUESTA azienda (il super admin e chi ha più aziende le vedevano tutte).
        .eq("company_id", companyId)
        .order("priorita", { ascending: true });
      if (error) throw error;
      return (data ?? []) as EmailRegola[];
    },
    staleTime: 60 * 1000,
  });
}

export function useSaveEmailRegola() {
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (regola: Partial<EmailRegola>) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const payload = {
        nome: regola.nome,
        origine: regola.origine ?? "manuale",
        stato: regola.stato ?? "attiva",
        priorita: regola.priorita ?? 100,
        combinatore: regola.combinatore ?? "AND",
        condizioni: regola.condizioni ?? [],
        azioni: regola.azioni ?? [],
      };
      if (regola.id) {
        const { error } = await (supabase as any).from("email_regole").update(payload).eq("id", regola.id);
        if (error) throw error;
        return { id: regola.id };
      }
      // company_id è obbligatorio e senza valore predefinito: fino al 26/09/2026 non
      // si mandava, e ogni regola nuova falliva (in tutte le aziende: zero regole).
      if (!companyId) throw new Error("Nessuna azienda selezionata.");
      const { data, error } = await (supabase as any)
        .from("email_regole")
        .insert({ ...payload, company_id: companyId })
        .select("id")
        .single();
      if (error) throw error;
      return { id: data.id };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-regole"] });
      toast.success("Regola salvata.");
    },
    onError: (e) => toast.error("Errore salvataggio regola", { description: messaggioErrore(e) }),
  });
}

export function useDeleteEmailRegola() {
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { error } = await (supabase as any).from("email_regole").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["email-regole"] });
      toast.success("Regola eliminata.");
    },
  });
}

export function useToggleEmailRegola() {
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: EmailRegola["stato"] }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { error } = await (supabase as any).from("email_regole").update({ stato }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["email-regole"] }),
  });
}

// ─── L3 batch trigger — admin only ────────────────────────────────────────────

export interface L3BatchResult {
  batched: number;
  classified: number;
  da_rivedere: number;
  processed?: number;
  elapsed_ms?: number;
  anthropic_usage?: Record<string, number>;
}

// ─── MP-EMAIL-AI-04 — Silvio query in linguaggio naturale ─────────────────────

export interface SilvioQueryResult {
  ok: boolean;
  intent: string;
  azione: string;
  count: number;
  risultati: Array<{
    email_id: string; thread_id: string | null; subject: string | null;
    from_email: string; received_at: string; categoria: string; score?: number | null;
  }>;
  sintesi: string | null;
}

export function useSilvioEmailQuery() {
  return useMutation({
    mutationFn: async (input: { query: string; azione?: "lista" | "conteggio" | "sintesi" }): Promise<SilvioQueryResult> => {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-silvio-query`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      return json as SilvioQueryResult;
    },
    onError: (e) => toast.error("Errore ricerca Silvio", { description: messaggioErrore(e) }),
  });
}

export function useL3BatchClassify() {
  return useMutation({
    mutationFn: async (opts: { company_id?: string; limit?: number; dry_run?: boolean }): Promise<L3BatchResult> => {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");

      const res = await fetch(`${FN_BASE}/email-ai-l3-batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: "live", ...opts }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      return json as L3BatchResult;
    },
  });
}

// ─── MP-EMAIL-AI-06 — Estrazione allegati PDF → bozza gestionale ──────────────

export interface DocumentoEstratto {
  id: string;
  company_id: string;
  email_id: string | null;
  attachment_id: string | null;
  tipo: string;
  confidenza_tipo: number | null;
  campi: Record<string, { valore: string | number | null; conf: number }>;
  dati_incerti: string[];
  note: string | null;
  stato: "da_confermare" | "confermato" | "scartato" | "duplicato";
  fornitore_match_id: string | null;
  fornitore_match_tipo: string | null;
  dedup_fattura_id: string | null;
  iban_estratto: string | null;
  iban_alert: boolean;
  pdf_storage_bucket: string | null;
  pdf_storage_path: string | null;
  created_at: string;
}

// Tabella non ancora nei tipi generati (schema applicato al release MP-06): cast localizzato.
const sbAny = supabase as unknown as {
  from: (t: string) => QueryLibera;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
};

/** Contratto minimo per tabelle non ancora incluse nei tipi generati. I risultati restano unknown. */
interface RispostaLibera {
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}
interface QueryLibera extends PromiseLike<RispostaLibera> {
  select(colonne?: string, opzioni?: { count?: "exact"; head?: boolean }): QueryLibera;
  eq(colonna: string, valore: unknown): QueryLibera;
  neq(colonna: string, valore: unknown): QueryLibera;
  in(colonna: string, valori: unknown[]): QueryLibera;
  order(colonna: string, opzioni?: { ascending?: boolean }): QueryLibera;
  limit(quanti: number): QueryLibera;
  update(valori: Record<string, unknown>): QueryLibera;
  insert(valori: Record<string, unknown> | Record<string, unknown>[]): QueryLibera;
  delete(): QueryLibera;
  is(colonna: string, valore: null | boolean): QueryLibera;
  single(): QueryLibera;
  maybeSingle(): QueryLibera;
}
const dbLibero = supabase as unknown as { from: (t: string) => QueryLibera };

export function useEstraiAllegato() {
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email_id: string; attachment_index: number; rileggi?: boolean }): Promise<{ ok?: boolean; draft?: DocumentoEstratto; skipped?: string; reason?: string }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-estrai-allegato`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      const json = await res.json();
      // Carta mancante o abbonamento sospeso (402 payment_method_required): si apre
      // la finestra della carta. Qui fetch è diretto, il client supabase non lo vede.
      if (!res.ok) {
        segnalaBloccoDaRisposta(res.status, json);
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    onSuccess: (data, vars) => {
      if (data.skipped) {
        toast.info(data.skipped === "in_corso" ? "Lettura già in corso" : "Estrazione non necessaria", { description: data.reason || data.skipped });
      } else {
        toast.success("Bozza pronta", { description: "Dati estratti dal documento. Controlla i campi evidenziati." });
        void qc.invalidateQueries({ queryKey: ["email-documenti-estratti", vars.email_id] });
        void qc.invalidateQueries({ queryKey: ["email-documenti-da-confermare"] });
      }
    },
    onError: (e) => toast.error("Errore estrazione", { description: messaggioErrore(e) }),
  });
}

export function useDocumentiEstrattiPerEmail(emailId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-documenti-estratti", emailId, access.key],
    enabled: access.allowed && !!emailId,
    // Riconcilia anche letture avviate da un'altra sessione o dal cron rapido.
    refetchInterval: 30_000,
    queryFn: async (): Promise<DocumentoEstratto[]> => {
      if(access.positive)return listEmailConfirmations<DocumentoEstratto>(access.company,"document",{email:emailId});
      const { data, error } = await sbAny
        .from("email_documento_estratto")
        .select("*")
        .eq("email_id", emailId as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as DocumentoEstratto[]) || [];
    },
  });
}

export function useAggiornaStatoDocumentoEstratto() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; stato: "confermato" | "scartato"; email_id?: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await setEmailConfirmationStatus("document",input.id,input.stato);return input;}
      const patch: Record<string, unknown> = { stato: input.stato };
      if (input.stato === "confermato") {
        const { data: u } = await supabase.auth.getUser();
        patch.confirmed_by = u.user?.id ?? null;
        patch.confirmed_at = new Date().toISOString();
      }
      const { error } = await sbAny.from("email_documento_estratto").update(patch).eq("id", input.id);
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => {
      toast.success(input.stato === "confermato" ? "Documento confermato" : "Bozza scartata");
      void qc.invalidateQueries({ queryKey: ["email-documenti-estratti", input.email_id] });
      // P0-A: rinfresca anche il pannello company-wide dei documenti fotografati (email_id NULL).
      void qc.invalidateQueries({ queryKey: ["email-documenti-estratti-da-registrare"] });
      // L'elenco unico «Documenti da confermare» e il numero in home.
      void qc.invalidateQueries({ queryKey: ["email-documenti-da-confermare"] });
    },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── Elenco unico «Documenti da confermare» (30/10/2026) ──────────────────────
// Le bozze lette dagli allegati si vedevano solo aprendo la singola email: 158 ferme,
// nessuna confermata. Regole dell'elenco e del numero in lib/email-ai/documentiDaConfermare.ts.

export interface DocumentoDaConfermare extends DocumentoEstratto {
  /** L'email da cui viene (null se il documento è arrivato senza email, per esempio da WhatsApp). */
  email: {
    thread_id: string | null;
    subject: string | null;
    from_name: string | null;
    from_email: string | null;
    received_at: string | null;
  } | null;
}

/** Le bozze che aspettano una persona, dalla più recente, con l'email da cui vengono. */
export function useDocumentiDaConfermare(companyId: string | null | undefined, enabled = true) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-documenti-da-confermare", "elenco", companyId, access.key],
    enabled: access.allowed && enabled && !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<DocumentoDaConfermare[]> => {
      if(access.positive)return listEmailConfirmations<DocumentoDaConfermare>(access.company,"document",{state:"da_confermare",limit:LIMITE_ELENCO});
      const { data, error } = await dbLibero
        .from("email_documento_estratto")
        .select("*, email:email_inbox(thread_id, subject, from_name, from_email, received_at)")
        .eq("company_id", companyId as string)
        .eq("stato", "da_confermare")
        .order("created_at", { ascending: false })
        .limit(LIMITE_ELENCO);
      if (error) throw error;
      return (data as unknown as DocumentoDaConfermare[]) ?? [];
    },
  });
}

/** Quante bozze di documenti veri (non «altro») aspettano: il numero in home. Chi non è staff email ne vede 0 (lo decide il database). */
export function useDocumentiDaConfermareCount(companyId: string | null | undefined, enabled = true) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-documenti-da-confermare", "conteggio", companyId, access.key],
    enabled: access.allowed && enabled && !!companyId,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<number> => {
      if(access.positive)return countEmailConfirmations(access.company);
      const { count, error } = await dbLibero
        .from("email_documento_estratto")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId as string)
        .eq("stato", "da_confermare")
        .neq("tipo", TIPO_ALTRO);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** Scarta più bozze insieme (per esempio tutti gli «altro»). Tocca solo quelle ancora da confermare. */
export function useScartaDocumentiEstratti() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<number> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if (ids.length === 0) return 0;
      if(access.positive)return discardEmailConfirmations(ids);
      const { error } = await dbLibero
        .from("email_documento_estratto")
        .update({ stato: "scartato" })
        .in("id", ids)
        .eq("stato", "da_confermare");
      if (error) throw error;
      return ids.length;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? "Documento scartato" : `${n} documenti scartati`);
      void qc.invalidateQueries({ queryKey: ["email-documenti-da-confermare"] });
      void qc.invalidateQueries({ queryKey: ["email-documenti-estratti"] });
    },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-07 — DDT → proposta di carico magazzino ──────────────────────

export interface DdtCaricoRiga {
  descrizione: string;
  codice: string | null;
  qta_bolla: number;
  qta_ordine: number | null;
  qta_residua?: number | null;
  scostamento: number | null;
  po_item_id: string | null;
  note: string | null;
}
export interface DdtCarico {
  id: string;
  company_id?: string;
  email_id: string | null;
  documento_estratto_id: string | null;
  ddt_numero: string | null;
  ddt_data?: string | null;
  purchase_order_numero: string | null;
  senza_ordine: boolean;
  avviso_ordine?: string | null;
  righe: DdtCaricoRiga[];
  scostamenti_totali: number;
  stato: "bozza" | "confermato" | "scartato";
  created_at: string;
  /** L6: la bolla nata dalla conferma. La merce entra confermando la bolla. */
  ddt_ricezione_id?: string | null;
}

export function useCreaCaricoDdt() {
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { documento_estratto_id: string; email_id?: string }): Promise<{ ok?: boolean; carico?: DdtCarico; error?: string; reason?: string }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-ddt-carico`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ documento_estratto_id: input.documento_estratto_id }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      return out;
    },
    onSuccess: (data, vars) => {
      if (data.carico) {
        const s = data.carico.scostamenti_totali;
        toast.success("Carico proposto", { description: s > 0 ? `${s} righe con scostamento da verificare.` : "Quantità coerenti con l'ordine." });
        void qc.invalidateQueries({ queryKey: ["email-ddt-carichi", vars.email_id] });
        void qc.invalidateQueries({ queryKey: ["email-ddt-carichi", "documento"] });
      }
    },
    onError: (e) => toast.error("Errore carico", { description: messaggioErrore(e) }),
  });
}

export function useCarichiDdtPerEmail(emailId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-ddt-carichi", emailId, access.key],
    enabled: access.allowed && !!emailId,
    queryFn: async (): Promise<DdtCarico[]> => {
      if(access.positive)return listEmailConfirmations<DdtCarico>(access.company,"load",{email:emailId});
      const { data, error } = await sbAny
        .from("email_ddt_carico")
        .select("*")
        .eq("email_id", emailId as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as DdtCarico[]) || [];
    },
  });
}

/** I carichi proposti da una bozza: l'elenco unico li mostra sotto la bozza, anche se non ha un'email. */
export function useCarichiDdtPerDocumento(documentoId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-ddt-carichi", "documento", documentoId, access.key],
    enabled: access.allowed && !!documentoId,
    queryFn: async (): Promise<DdtCarico[]> => {
      if(access.positive)return listEmailConfirmations<DdtCarico>(access.company,"load",{document:documentoId});
      const { data, error } = await dbLibero
        .from("email_ddt_carico")
        .select("*")
        .eq("documento_estratto_id", documentoId as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as DdtCarico[]) || [];
    },
  });
}

export function useAggiornaStatoCaricoDdt() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; stato: "confermato" | "scartato"; email_id?: string; documento_estratto_id?: string | null }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if (input.stato === "confermato") {
        // L6, 07/12/2026: confermare la bozza crea la bolla con le sue righe, NON la giacenza.
        // La merce entra quando si conferma la consegna dalla bolla, come per ogni altra bolla:
        // una strada sola, così la stessa merce non entra due volte.
        const { data, error } = access.positive
          ? {data:await commitEmailConfirmation("load",input.id),error:null}
          : await sbAny.rpc("conferma_carico_ddt", { p_carico_id: input.id });
        if (error) throw new Error(error.message);
        const esito = data as {
          ok: boolean; errore?: string; caricati?: unknown[]; da_abbinare?: unknown[];
          ricezione_id?: string | null; numero_ddt?: string | null; righe_create?: number; gia_arrivata?: boolean;
        };
        if (!esito?.ok) throw new Error(esito?.errore ?? "Conferma non riuscita");
        // Il carico è fatto: la bozza del DDT da cui nasce ha esaurito il suo scopo e esce
        // dall'elenco «Documenti da confermare» (altrimenti il numero non scenderebbe mai
        // per i DDT). Non è essenziale: se non riesce, il carico resta confermato.
        if (access.positive && input.documento_estratto_id) {
          try {await setEmailConfirmationStatus("document",input.documento_estratto_id,"confermato");}
          catch(error){console.warn("[email-ai] bozza del DDT non segnata come confermata:",error);}
        } else if (input.documento_estratto_id) {
          const { data: u } = await supabase.auth.getUser();
          const { error: errBozza } = await dbLibero
            .from("email_documento_estratto")
            .update({ stato: "confermato", confirmed_by: u.user?.id ?? null, confirmed_at: new Date().toISOString() })
            .eq("id", input.documento_estratto_id)
            .eq("stato", "da_confermare");
          if (errBozza) console.warn("[email-ai] bozza del DDT non segnata come confermata:", errBozza.message);
        }
        return {
          ...input, caricati: esito.caricati?.length ?? 0, daAbbinare: esito.da_abbinare?.length ?? 0,
          ricezioneId: esito.ricezione_id ?? null, numeroDdt: esito.numero_ddt ?? null,
          righeCreate: esito.righe_create ?? 0, giaArrivata: !!esito.gia_arrivata,
        };
      }
      if(access.positive){await setEmailConfirmationStatus("load",input.id,input.stato);return{...input,caricati:0,daAbbinare:0,ricezioneId:null,numeroDdt:null,righeCreate:0,giaArrivata:false};}
      const patch: Record<string, unknown> = { stato: input.stato };
      const { error } = await sbAny.from("email_ddt_carico").update(patch).eq("id", input.id);
      if (error) throw error;
      return { ...input, caricati: 0, daAbbinare: 0, ricezioneId: null, numeroDdt: null, righeCreate: 0, giaArrivata: false };
    },
    onSuccess: (input) => {
      if (input.stato === "confermato") {
        const bolla = input.numeroDdt ? `Bolla ${input.numeroDdt}` : "Bolla";
        const apri = input.ricezioneId
          ? { label: "Apri la bolla", onClick: () => window.location.assign(`/azienda/ddt/${input.ricezioneId}`) }
          : undefined;
        toast.success(`${bolla} registrata`, {
          description: input.giaArrivata
            ? "La sua merce era già stata registrata: niente da caricare di nuovo."
            : input.righeCreate > 0
              ? `${input.righeCreate === 1 ? "1 riga" : `${input.righeCreate} righe`} da confermare: la merce entra in magazzino quando confermi la consegna dalla bolla.`
              : "La merce entra in magazzino quando confermi la consegna dalla bolla.",
          action: apri,
          duration: 10_000,
        });
      } else {
        toast.success("Carico scartato");
      }
      void qc.invalidateQueries({ queryKey: ["email-ddt-carichi", input.email_id] });
      void qc.invalidateQueries({ queryKey: ["email-ddt-carichi", "documento"] });
      // Il DDT confermato esce anche dall'elenco unico e dal numero in home.
      void qc.invalidateQueries({ queryKey: ["email-documenti-da-confermare"] });
      void qc.invalidateQueries({ queryKey: ["email-documenti-estratti"] });
      // P0-A: rinfresca anche il pannello company-wide dei DDT fotografati (email_id NULL).
      void qc.invalidateQueries({ queryKey: ["email-ddt-carichi-da-registrare"] });
      void qc.invalidateQueries({ queryKey: ["warehouse"] });
      void qc.invalidateQueries({ queryKey: ["magazzino-righe-da-abbinare"] });
      void qc.invalidateQueries({ queryKey: ["ddt-ricezione"] });
    },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── P0-A — DDT fotografati in cantiere / doc senza email (email_id IS NULL) ──
// I DDT scattati dall'operaio via WhatsApp generano la stessa bozza di carico
// del flusso email, ma con email_id NULL: non compaiono nei pannelli per-email.
// Queste query company-wide alimentano la Regia WhatsApp (OperationalControlPage).

export function useCarichiDaRegistrare(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["email-ddt-carichi-da-registrare", companyId],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<DdtCarico[]> => {
      const { data, error } = await sbAny
        .from("email_ddt_carico")
        .select("*")
        .eq("company_id", companyId as string)
        .is("email_id", null)
        .eq("stato", "bozza")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data as unknown as DdtCarico[]) || [];
    },
  });
}

export function useDocumentiEstrattiDaRegistrare(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["email-documenti-estratti-da-registrare", companyId],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<DocumentoEstratto[]> => {
      const { data, error } = await sbAny
        .from("email_documento_estratto")
        .select("*")
        .eq("company_id", companyId as string)
        .is("email_id", null)
        .eq("stato", "da_confermare")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data as unknown as DocumentoEstratto[]) || [];
    },
  });
}

// ─── MP-EMAIL-AI-08 — Email → bozza opportunità ───────────────────────────────

export interface OpportunitaBozza {
  id: string;
  email_id: string | null;
  cliente_match_id: string | null;
  cliente_nuovo: { nome: string | null; email: string | null; telefono: string | null } | null;
  tipo_lavoro: string | null;
  indirizzo: string | null;
  tempistiche: string | null;
  vincoli: string | null;
  richiesta_sintesi: string | null;
  stato: "bozza" | "aperta" | "scartata";
  created_at: string;
}

export function useApriOpportunita() {
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email_id: string }): Promise<{ ok?: boolean; bozza?: OpportunitaBozza; cliente_trovato?: boolean; error?: string }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-opportunita`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      return out;
    },
    onSuccess: (data, vars) => {
      toast.success("Opportunità preparata", { description: data.cliente_trovato ? "Cliente collegato dal CRM." : "Cliente nuovo: proposta dai dati firma." });
      void qc.invalidateQueries({ queryKey: ["email-opportunita-bozze", vars.email_id] });
    },
    onError: (e) => toast.error("Errore opportunità", { description: messaggioErrore(e) }),
  });
}

export function useOpportunitaBozzePerEmail(emailId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-opportunita-bozze", emailId, access.key],
    enabled: access.allowed && !!emailId,
    queryFn: async (): Promise<OpportunitaBozza[]> => {
      if(access.positive)return listEmailConfirmations<OpportunitaBozza>(access.company,"opportunity",{email:emailId});
      const { data, error } = await sbAny
        .from("email_opportunita_bozza")
        .select("*")
        .eq("email_id", emailId as string)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as OpportunitaBozza[]) || [];
    },
  });
}

export function useAggiornaStatoOpportunita() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; stato: "aperta" | "scartata"; email_id?: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await setEmailConfirmationStatus("opportunity",input.id,input.stato);return input;}
      const patch: Record<string, unknown> = { stato: input.stato };
      if (input.stato === "aperta") {
        const { data: u } = await supabase.auth.getUser();
        patch.confirmed_by = u.user?.id ?? null;
        patch.confirmed_at = new Date().toISOString();
      }
      const { error } = await sbAny.from("email_opportunita_bozza").update(patch).eq("id", input.id);
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => {
      toast.success(input.stato === "aperta" ? "Opportunità segnata come aperta" : "Bozza scartata");
      void qc.invalidateQueries({ queryKey: ["email-opportunita-bozze", input.email_id] });
    },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-09 — Email/documento → scadenza previsionale ─────────────────

export interface ScadenzaBozza {
  id: string;
  email_id: string | null;
  documento_estratto_id: string | null;
  direzione: "entrata" | "uscita";
  amount: number;
  due_date: string;
  descrizione: string | null;
  dedup_scadenza_id: string | null;
  scadenza_creata_id: string | null;
  stato: "bozza" | "aggiunta" | "scartata";
  created_at: string;
}

export function useRilevaScadenza() {
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { documento_estratto_id: string; email_id?: string }): Promise<{ ok?: boolean; bozza?: ScadenzaBozza; skipped?: string; reason?: string; gia_presente?: boolean }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-scadenza`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ documento_estratto_id: input.documento_estratto_id }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      return out;
    },
    onSuccess: (data, vars) => {
      if (data.skipped) toast.info("Nessuna scadenza", { description: data.reason || data.skipped });
      else { toast.success("Scadenza rilevata", { description: "Controlla e aggiungila allo scadenzario." }); void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", vars.email_id] }); void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", "documento"] }); }
    },
    onError: (e) => toast.error("Errore scadenza", { description: messaggioErrore(e) }),
  });
}

export function useScadenzeBozzePerEmail(emailId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-scadenze-bozze", emailId, access.key],
    enabled: access.allowed && !!emailId,
    queryFn: async (): Promise<ScadenzaBozza[]> => {
      if(access.positive)return listEmailConfirmations<ScadenzaBozza>(access.company,"deadline",{email:emailId});
      const { data, error } = await sbAny
        .from("email_scadenza_bozza").select("*").eq("email_id", emailId as string).order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as ScadenzaBozza[]) || [];
    },
  });
}

/** Le scadenze rilevate da una bozza: l'elenco unico le mostra sotto la bozza, anche se non ha un'email. */
export function useScadenzeBozzePerDocumento(documentoId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-scadenze-bozze", "documento", documentoId, access.key],
    enabled: access.allowed && !!documentoId,
    queryFn: async (): Promise<ScadenzaBozza[]> => {
      if(access.positive)return listEmailConfirmations<ScadenzaBozza>(access.company,"deadline",{document:documentoId});
      const { data, error } = await dbLibero
        .from("email_scadenza_bozza").select("*").eq("documento_estratto_id", documentoId as string).order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as ScadenzaBozza[]) || [];
    },
  });
}

// Bozze scadenza company-wide create da chat/foto (email_id NULL) → "Da registrare".
export function useScadenzeBozzeDaRegistrare(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["scadenze-bozze-da-registrare", companyId],
    enabled: !!companyId,
    staleTime: 30_000,
    queryFn: async (): Promise<ScadenzaBozza[]> => {
      const { data, error } = await sbAny
        .from("email_scadenza_bozza").select("*")
        .eq("company_id", companyId as string).is("email_id", null).eq("stato", "bozza")
        .order("due_date", { ascending: true }).limit(60);
      if (error) throw error;
      return (data as unknown as ScadenzaBozza[]) || [];
    },
  });
}

export function useConfermaScadenza() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; email_id?: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){const result=await commitEmailConfirmation("deadline",input.id);return{id:input.id,scadenza_id:result.scadenza_id as string};}
      const { data, error } = await (supabase.rpc as any)("email_scadenza_conferma", { p_bozza_id: input.id });
      if (error) throw error;
      return { id: input.id, scadenza_id: data as string };
    },
    onSuccess: (_d, vars) => {
      toast.success("Aggiunta allo scadenzario", { description: "Voce previsionale creata nel Cashflow." });
      void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", vars.email_id] });
      void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", "documento"] });
      void qc.invalidateQueries({ queryKey: ["scadenze-bozze-da-registrare"] });
      void qc.invalidateQueries({ queryKey: ["scadenzario"] });
    },
    onError: (e) => toast.error("Errore conferma", { description: messaggioErrore(e) }),
  });
}

export function useScartaScadenza() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; email_id?: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await setEmailConfirmationStatus("deadline",input.id,"scartata");return input;}
      const { error } = await sbAny.from("email_scadenza_bozza").update({ stato: "scartata" }).eq("id", input.id);
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => { toast.success("Scadenza scartata"); void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", input.email_id] }); void qc.invalidateQueries({ queryKey: ["email-scadenze-bozze", "documento"] }); void qc.invalidateQueries({ queryKey: ["scadenze-bozze-da-registrare"] }); },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-10 — Collegamenti email ↔ cantieri/pratiche ──────────────────

export interface EmailCollegamento {
  id: string;
  email_id: string;
  oggetto_tipo: "cantiere" | "pratica";
  oggetto_id: string;
  origine: string;
  created_at: string;
}
export interface OggettoOpzione {
  tipo: "cantiere" | "pratica";
  id: string;
  label: string;
}

export function useCollegamentiPerEmail(emailId: string | null | undefined) {
  return useQuery({
    queryKey: ["email-collegamenti", emailId],
    enabled: !!emailId,
    queryFn: async (): Promise<EmailCollegamento[]> => {
      const { data, error } = await sbAny
        .from("email_collegamenti").select("id, email_id, oggetto_tipo, oggetto_id, origine, created_at")
        .eq("email_id", emailId as string).order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as EmailCollegamento[]) || [];
    },
  });
}

export function useCantieriPraticheOpzioni(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["email-collega-opzioni", companyId],
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    queryFn: async (): Promise<OggettoOpzione[]> => {
      const out: OggettoOpzione[] = [];
      const { data: orders } = await sbAny
        .from("orders").select("id, client_name, client_company, indirizzo_lavori")
        .eq("company_id", companyId as string).order("created_at", { ascending: false }).limit(80);
      for (const o of (orders as any[]) || []) {
        const nome = [o.client_name || o.client_company, o.indirizzo_lavori].filter(Boolean).join(" — ");
        out.push({ tipo: "cantiere", id: o.id, label: nome || `Commessa ${String(o.id).slice(0, 8)}` });
      }
      const { data: pratiche } = await sbAny
        .from("pratiche_edilizie").select("id, tipo_pratica")
        .eq("company_id", companyId as string).order("created_at", { ascending: false }).limit(80);
      for (const p of (pratiche as any[]) || []) {
        out.push({ tipo: "pratica", id: p.id, label: `Pratica ${p.tipo_pratica || String(p.id).slice(0, 8)}` });
      }
      return out;
    },
  });
}

export function useCollegaEmail() {
  const canAct = useNativeEmailAction("email_operativa.7");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email_id: string; thread_id?: string | null; oggetto_tipo: "cantiere" | "pratica"; oggetto_id: string; company_id: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: u } = await supabase.auth.getUser();
      const { error } = await sbAny.from("email_collegamenti").insert({
        company_id: input.company_id,
        email_id: input.email_id,
        thread_id: input.thread_id ?? null,
        oggetto_tipo: input.oggetto_tipo,
        oggetto_id: input.oggetto_id,
        origine: "manuale",
        collegato_da: u.user?.id ?? null,
      });
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => { toast.success("Email collegata"); void qc.invalidateQueries({ queryKey: ["email-collegamenti", input.email_id] }); },
    onError: (e) => {
      const msg = testoGrezzoErrore(e);
      toast.error(/duplicate|unique/i.test(msg) ? "Già collegata a questo elemento" : "Errore collegamento", { description: msg.slice(0, 120) });
    },
  });
}

export function useScollegaEmail() {
  const canAct = useNativeEmailAction("email_operativa.7");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; email_id: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { error } = await sbAny.from("email_collegamenti").delete().eq("id", input.id);
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => { toast.success("Collegamento rimosso"); void qc.invalidateQueries({ queryKey: ["email-collegamenti", input.email_id] }); },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-11 — Email → bozza evento/appuntamento ───────────────────────

export interface EventoBozza {
  id: string;
  email_id: string | null;
  titolo: string | null;
  inizio: string | null;
  tutto_il_giorno: boolean;
  luogo: string | null;
  ambiguo: boolean;
  nota: string | null;
  stato: "bozza" | "aggiunto" | "scartato";
  created_at: string;
}

export function useRilevaEvento() {
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email_id: string }): Promise<{ ok?: boolean; bozza?: EventoBozza; skipped?: string; reason?: string }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-evento`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      return out;
    },
    onSuccess: (data, vars) => {
      if (data.skipped) toast.info("Nessun appuntamento", { description: data.reason || data.skipped });
      else { toast.success("Appuntamento rilevato", { description: "Controlla la data e aggiungilo in agenda." }); void qc.invalidateQueries({ queryKey: ["email-eventi-bozze", vars.email_id] }); }
    },
    onError: (e) => toast.error("Errore rilevazione", { description: messaggioErrore(e) }),
  });
}

export function useEventiBozzePerEmail(emailId: string | null | undefined) {
  const access=useEmailConfirmationAccess();
  return useQuery({
    queryKey: ["email-eventi-bozze", emailId, access.key],
    enabled: access.allowed && !!emailId,
    queryFn: async (): Promise<EventoBozza[]> => {
      if(access.positive)return listEmailConfirmations<EventoBozza>(access.company,"event",{email:emailId});
      const { data, error } = await sbAny
        .from("email_evento_bozza").select("*").eq("email_id", emailId as string).order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as EventoBozza[]) || [];
    },
  });
}

export function useAggiornaStatoEvento() {
  const access=useEmailConfirmationAccess();
  const canAct = useNativeEmailAction("email_operativa.10");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; stato: "aggiunto" | "scartato"; email_id?: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await setEmailConfirmationStatus("event",input.id,input.stato);return input;}
      const patch: Record<string, unknown> = { stato: input.stato };
      if (input.stato === "aggiunto") {
        const { data: u } = await supabase.auth.getUser();
        patch.confirmed_by = u.user?.id ?? null;
        patch.confirmed_at = new Date().toISOString();
      }
      const { error } = await sbAny.from("email_evento_bozza").update(patch).eq("id", input.id);
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => { toast.success(input.stato === "aggiunto" ? "Aggiunto in agenda" : "Scartato"); void qc.invalidateQueries({ queryKey: ["email-eventi-bozze", input.email_id] }); },
    onError: (e) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-12 — Bonifica arretrato (panoramica + azioni di massa) ────────

export interface BonificaGruppo { categoria: string; n: number; }

export function useBonificaOverview() {
  const access=useEmailCleanupAccess();
  return useQuery({
    queryKey: ["email-bonifica-overview",access.key],
    enabled:access.allowed,
    queryFn: async (): Promise<BonificaGruppo[]> => {
      if(access.positive)return emailCleanupOverview(access.company);
      const { data, error } = await (supabase.rpc as any)("bonifica_overview");
      if (error) throw error;
      return ((data as any[]) || []).map((r) => ({ categoria: r.categoria, n: Number(r.n) }));
    },
    staleTime: 30 * 1000,
  });
}

export function useBonificaArchivia() {
  const access=useEmailCleanupAccess();
  const canAct = useNativeEmailAction("email_operativa.8");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { categoria: string }): Promise<{ count: number; azione_id?: string }> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive)return emailCleanupCommand(access.company,"archive",input.categoria);
      const { data, error } = await (supabase.rpc as any)("bonifica_archivia_categoria", { p_categoria: input.categoria });
      if (error) throw error;
      return data as { count: number; azione_id?: string };
    },
    onSuccess: (data) => {
      toast.success(`${data.count} email archiviate`, { description: data.azione_id ? "Puoi annullare l'operazione." : undefined });
      void qc.invalidateQueries({ queryKey: ["email-bonifica-overview"] });
      void qc.invalidateQueries({ queryKey: ["email-threads"] });
    },
    onError: (e) => toast.error("Errore bonifica", { description: messaggioErrore(e) }),
  });
}

export function useBonificaAnnulla() {
  const access=useEmailCleanupAccess();
  const canAct = useNativeEmailAction("email_operativa.8");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { azione_id: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive)return emailCleanupCommand(access.company,"undo",input.azione_id);
      const { data, error } = await (supabase.rpc as any)("bonifica_annulla", { p_azione_id: input.azione_id });
      if (error) throw error;
      return data as { count: number };
    },
    onSuccess: (data) => {
      toast.success(`Ripristinate ${data.count} email`);
      void qc.invalidateQueries({ queryKey: ["email-bonifica-overview"] });
      void qc.invalidateQueries({ queryKey: ["email-threads"] });
    },
    onError: (e) => toast.error("Errore annulla", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-16 — Domini noti fornitori/clienti (per look-alike) ──────────

export function useDominiFornitoriNoti(companyId: string | null | undefined) {
  return useQuery({
    queryKey: ["email-domini-noti", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<string[]> => {
      const set = new Set<string>();
      const add = (email?: string | null) => {
        const d = (email || "").toLowerCase().match(/@([^@\s>]+)/)?.[1];
        if (d && !["gmail.com", "libero.it", "hotmail.com", "outlook.com", "yahoo.it", "yahoo.com", "icloud.com", "pec.it", "tin.it"].includes(d)) set.add(d);
      };
      const { data: anag } = await sbAny.from("anagrafiche_native").select("email, email_fatture").eq("company_id", companyId as string).limit(500);
      for (const a of (anag as any[]) || []) { add(a.email); add(a.email_fatture); }
      const { data: sup } = await sbAny.from("suppliers").select("email").eq("company_id", companyId as string).limit(500);
      for (const s of (sup as any[]) || []) add(s.email);
      return Array.from(set);
    },
  });
}

// ─── MP-EMAIL-AI-14 — Digest "La tua giornata" ────────────────────────────────

export interface Digest { titolo: string; righe: string[]; }

export function useDigest() {
  return useQuery({
    queryKey: ["email-digest"],
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<Digest> => {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-digest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
      return (out.digest as Digest) || { titolo: "La tua giornata", righe: [] };
    },
  });
}

// ─── MP-EMAIL-AI-15 — Deliverability (verifica SPF/DKIM/DMARC) ─────────────────

export interface DeliverabilityRecord { tipo: string; host: string; valore: string; nota: string; }
export interface DeliverabilityStato {
  ok?: boolean;
  dominio: string;
  spf_ok: boolean;
  dkim_ok: boolean;
  dkim_selector?: string | null;
  dmarc_ok: boolean;
  dmarc_policy?: string | null;
  suggeriti: { spf: DeliverabilityRecord | null; dmarc: DeliverabilityRecord | null; dkim: DeliverabilityRecord | null };
}

export function useVerificaDeliverability() {
  const canAct = useNativeEmailAction("email_caselle.5");
  return useMutation({
    mutationFn: async (input?: { domain?: string }): Promise<DeliverabilityStato> => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Non autenticato");
      const res = await fetch(`${FN_BASE}/email-ai-deliverability`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input || {}),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || out.reason || `HTTP ${res.status}`);
      return out as DeliverabilityStato;
    },
    onError: (e) => toast.error("Errore verifica DNS", { description: messaggioErrore(e) }),
  });
}

// ─── MP-EMAIL-AI-13 — Sequenze in uscita (follow-up / solleciti / ricontatti) ──

export interface SequenzaStepDef {
  offset_giorni: number;
  oggetto: string;
  corpo_template: string;
  condizione_stop?: string;
}

export interface Sequenza {
  id: string;
  company_id: string;
  nome: string;
  tipo: "followup_preventivo" | "sollecito_pagamento" | "ricontatto_opportunita" | "conferma_appuntamento" | "altro";
  attiva: boolean;
  modalita_invio: "conferma" | "automatico";
  step: SequenzaStepDef[];
  limite_invii_giorno: number;
  oauth_connection_id: string | null;
  approvata_da: string | null;
  approvata_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SequenzaEsecuzione {
  id: string;
  sequenza_id: string;
  company_id: string;
  destinatario: string;
  destinatario_nome: string | null;
  entita_tipo: string | null;
  entita_id: string | null;
  step_corrente: number;
  stato: string;
  prossimo_invio_at: string | null;
  ultimo_invio_at: string | null;
  fermata_motivo: string | null;
  ancora_at: string;
  created_at: string;
  sequenza?: { nome: string; tipo: string } | null;
}

export interface SequenzaInvioAttesa {
  id: string;
  esecuzione_id: string;
  sequenza_id: string;
  company_id: string;
  step_index: number;
  outbox_id: string | null;
  oggetto: string | null;
  corpo_anteprima: string | null;
  stato: string;
  creato_at: string;
}

/** Elenco sequenze dell'azienda (RLS staff). */
export function useSequenze() {
  const access=useEmailRulesAccess();
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["email-sequenze", companyId, access.key],
    enabled: access.allowed && !!companyId,
    queryFn: async (): Promise<Sequenza[]> => {
      if(access.positive)return listEmailSequences<Sequenza>(access.company,"sequence");
      const { data, error } = await sbAny
        // Solo QUESTA azienda (il super admin e chi ha più aziende le vedevano tutte).
        .from("sequenze").select("*").eq("company_id" as never, companyId as never).order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as Sequenza[]) || [];
    },
  });
}

/** Crea o aggiorna una sequenza (la modifica disattiva: va riapprovata). */
export function useSalvaSequenza() {
  const access=useEmailRulesAccess();
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: Partial<Sequenza> & { company_id: string }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      const payload: Record<string, unknown> = {
        company_id: input.company_id,
        nome: input.nome,
        tipo: input.tipo,
        modalita_invio: input.modalita_invio,
        step: input.step,
        limite_invii_giorno: input.limite_invii_giorno,
        oauth_connection_id: input.oauth_connection_id ?? null,
      };
      if(access.positive)return commandEmailSequence("save",input.id??null,payload);
      if (input.id) {
        // modifica → torna in bozza (non attiva) finché non riapprovata
        const { error } = await sbAny.from("sequenze").update({ ...payload, attiva: false }).eq("id", input.id);
        if (error) throw error;
        return { id: input.id };
      }
      const { data, error } = await sbAny.from("sequenze").insert(payload).select("id").maybeSingle();
      if (error) throw error;
      return { id: (data as { id: string } | null)?.id };
    },
    onSuccess: () => {
      toast.success("Sequenza salvata", { description: "Va approvata prima di attivarla." });
      void qc.invalidateQueries({ queryKey: ["email-sequenze"] });
    },
    onError: (e) => toast.error("Errore salvataggio", { description: messaggioErrore(e) }),
  });
}

/** Approva i testi e attiva/disattiva la sequenza (cap.7). */
export function useApprovaAttivaSequenza() {
  const access=useEmailRulesAccess();
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; attiva: boolean }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await commandEmailSequence("approve",input.id,{attiva:input.attiva});return input;}
      const { error } = await (supabase.rpc as any)("sequenza_approva_attiva", { p_sequenza_id: input.id, p_attiva: input.attiva });
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => {
      toast.success(input.attiva ? "Sequenza attivata" : "Sequenza disattivata");
      void qc.invalidateQueries({ queryKey: ["email-sequenze"] });
    },
    onError: (e) => toast.error("Operazione non riuscita", { description: messaggioErrore(e) }),
  });
}

/** Arruola un destinatario ("attiva follow-up" da opportunità/preventivo). */
export function useEnrollSequenza() {
  const access=useEmailRulesAccess();
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      sequenza_id: string; destinatario: string; destinatario_nome?: string;
      thread_id?: string | null; entita_tipo?: string | null; entita_id?: string | null;
      variabili?: Record<string, unknown>; ancora_at?: string;
    }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive)return commandEmailSequence("enroll",input.sequenza_id,{destinatario:input.destinatario,destinatario_nome:input.destinatario_nome??null,thread_id:input.thread_id??null,entita_tipo:input.entita_tipo??null,entita_id:input.entita_id??null,variabili:input.variabili??{},ancora_at:input.ancora_at??new Date().toISOString()});
      const { data, error } = await (supabase.rpc as any)("sequenza_enroll", {
        p_sequenza_id: input.sequenza_id,
        p_destinatario: input.destinatario,
        p_destinatario_nome: input.destinatario_nome ?? null,
        p_thread_id: input.thread_id ?? null,
        p_entita_tipo: input.entita_tipo ?? null,
        p_entita_id: input.entita_id ?? null,
        p_variabili: input.variabili ?? {},
        p_ancora_at: input.ancora_at ?? new Date().toISOString(),
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Follow-up attivato", { description: "Si fermerà da solo appena il destinatario risponde." });
      void qc.invalidateQueries({ queryKey: ["email-sequenze-esecuzioni"] });
    },
    onError: (e) => toast.error("Impossibile attivare", { description: messaggioErrore(e) }),
  });
}

/** Cruscotto: esecuzioni (filtra per stato lato chiamante). */
export function useSequenzeEsecuzioni() {
  const access=useEmailRulesAccess();
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["email-sequenze-esecuzioni", companyId, access.key],
    enabled: access.allowed && !!companyId,
    queryFn: async (): Promise<SequenzaEsecuzione[]> => {
      if(access.positive)return listEmailSequences<SequenzaEsecuzione>(access.company,"run");
      const { data, error } = await sbAny
        .from("sequenze_esecuzioni")
        .select("*, sequenza:sequenze(nome,tipo)")
        // Solo QUESTA azienda (il super admin e chi ha più aziende le vedevano tutte).
        .eq("company_id" as never, companyId as never)
        .order("updated_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data as unknown as SequenzaEsecuzione[]) || [];
    },
  });
}

/** Invii pronti che attendono conferma umana (modalità 'conferma'). */
export function useInviiInAttesa() {
  const access=useEmailRulesAccess();
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["email-sequenze-invii-attesa", companyId, access.key],
    enabled: access.allowed && !!companyId,
    queryFn: async (): Promise<SequenzaInvioAttesa[]> => {
      if(access.positive)return listEmailSequences<SequenzaInvioAttesa>(access.company,"send");
      const { data, error } = await sbAny
        // Solo QUESTA azienda (il super admin e chi ha più aziende le vedevano tutte).
        .from("sequenze_invii").select("*").eq("stato", "in_attesa_conferma").eq("company_id" as never, companyId as never)
        .order("creato_at", { ascending: true }).limit(100);
      if (error) throw error;
      return (data as unknown as SequenzaInvioAttesa[]) || [];
    },
  });
}

/** Approva+invia (o salta) un invio in attesa. L'invio reale passa da email-send (JWT utente). */
export function useGestisciInvioSequenza() {
  const access=useEmailRulesAccess();
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { invio_id: string; outbox_id: string | null; azione: "inviato" | "saltato" }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if (input.azione === "inviato") {
        if (!input.outbox_id) throw new Error("Bozza non disponibile");
        const { data: session } = await supabase.auth.getSession();
        const token = session.session?.access_token;
        if (!token) throw new Error("Non autenticato");
        // Timeout 30s: se il provider si impalla, fallisci pulito invece di
        // restare in spinner infinito. La conferma RPC sotto parte SOLO se l'invio
        // è andato a buon fine → niente "inviato" fantasma.
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 30_000);
        try {
          const res = await fetch(`${FN_BASE}/email-send`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ outbox_id: input.outbox_id }),
            signal: ctrl.signal,
          });
          const json = await res.json();
          if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
        } catch (e) {
          throw ctrl.signal.aborted
            ? new Error("Invio in timeout (30s). L'email potrebbe essere ancora in coda: ricontrolla prima di reinviare.")
            : e;
        } finally {
          clearTimeout(timer);
        }
      }
      if(access.positive){await commandEmailSequence("send",input.invio_id,{azione:input.azione});return input;}
      const { error } = await (supabase.rpc as any)("sequenza_invio_conferma", { p_invio_id: input.invio_id, p_azione: input.azione });
      if (error) throw error;
      return input;
    },
    onSuccess: (input) => {
      toast.success(input.azione === "inviato" ? "Inviato" : "Step saltato");
      void qc.invalidateQueries({ queryKey: ["email-sequenze-invii-attesa"] });
      void qc.invalidateQueries({ queryKey: ["email-sequenze-esecuzioni"] });
    },
    onError: (e) => toast.error("Operazione non riuscita", { description: messaggioErrore(e) }),
  });
}

/** Pausa / riprendi / annulla un'esecuzione dal cruscotto. */
export function useStatoEsecuzioneSequenza() {
  const access=useEmailRulesAccess();
  const canAct = useNativeEmailAction("email_operativa.11");
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; stato: "attiva" | "in_pausa" | "annullata" }) => {
      if (!canAct) throw new Error("Operazione email non autorizzata.");
      if(access.positive){await commandEmailSequence("run",input.id,{stato:input.stato});return input;}
      const { error } = await (supabase.rpc as any)("sequenza_esecuzione_stato", { p_esecuzione_id: input.id, p_stato: input.stato });
      if (error) throw error;
      return input;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["email-sequenze-esecuzioni"] }); },
    onError: (e) => toast.error("Operazione non riuscita", { description: messaggioErrore(e) }),
  });
}
