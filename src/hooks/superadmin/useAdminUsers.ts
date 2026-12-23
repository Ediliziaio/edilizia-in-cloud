import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { captureVelocityError } from "@/lib/velocity/sentry";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { supabase } from "@/integrations/supabase/client";
import { emailCambiata, escapeRicerca, LIMITE_SESSIONI, type AzioneInsieme, type DatiContatti, type OrdineUtenti, type VistaUtenti } from "@/lib/admin/userDirectory";

/**
 * Gestione utenti a livello di piattaforma (F2-01 · F2-02 · F2-03).
 *
 * Prima non esisteva: 947 utenti erano raggiungibili solo passando dall'azienda
 * di appartenenza, e l'unico elenco globale — il selettore di quick login — si
 * fermava a 300 profili. Il modello dati c'era già per intero (telefono, blocco,
 * tentativi falliti su profiles; IP, dispositivo e revoca su user_sessions):
 * mancava il modo di interrogarlo.
 */

export interface AdminUserRow {
  id: string;
  email: string | null;
  nome: string | null;
  telefono: string | null;
  azienda_id: string | null;
  azienda_nome: string | null;
  ruoli: string[] | null;
  bloccato: boolean;
  motivo_blocco: string | null;
  bloccato_fino: string | null;
  tentativi_falliti: number;
  ultimo_accesso: string | null;
  sessioni_attive: number;
  creato_il: string;
  totale: number;
  /** Perché è «Da controllare», dal più urgente. Lo decide il database. */
  motivi_controllo?: string[] | null;
}

export interface AdminUserSession {
  id: string;
  azienda_nome: string | null;
  ip: string | null;
  dispositivo: string | null;
  browser: string | null;
  sistema: string | null;
  iniziata_il: string;
  ultima_attivita: string | null;
  attiva: boolean;
  revocata_da: string | null;
  motivo_revoca: string | null;
  /** Falso se la riga non è legata a un accesso: il server può solo chiuderli tutti. */
  collegata?: boolean;
}

export interface AdminUsersFilters {
  search?: string;
  role?: string | null;
  companyId?: string | null;
  group?: string | null;
  stato?: Exclude<VistaUtenti, "tutti"> | null;
  ordine?: OrdineUtenti;
  verso?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export function useAdminUsers(filters: AdminUsersFilters, options: { enabled?: boolean; staleTime?: number } = {}) {
  const pageSize = filters.pageSize ?? 50;
  const page = filters.page ?? 0;
  const ordine = filters.ordine ?? "accesso";
  const verso = filters.verso ?? (ordine === "accesso" ? "desc" : "asc");

  return useQuery({
    queryKey: [
      "admin-users", filters.search ?? "", filters.role ?? null,
      filters.companyId ?? null, filters.group ?? null, filters.stato ?? null, ordine, verso, page, pageSize,
    ],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_search_directory_users" as never, {
        p_search: escapeRicerca(filters.search?.trim() ?? "") || null,
        p_role: filters.role || null,
        p_group: filters.group || null,
        p_company_id: filters.companyId || null,
        p_stato: filters.stato || null,
        p_limit: pageSize,
        p_offset: page * pageSize,
        p_ordine: ordine,
        p_verso: verso,
      } as never);
      if (error) throw error;
      const rows = (data ?? []) as unknown as AdminUserRow[];
      return { rows, total: rows[0]?.totale ?? 0 };
    },
    enabled: options.enabled ?? true,
    staleTime: options.staleTime ?? 30_000,
    // Niente placeholderData: le righe del filtro precedente non devono restare azionabili.
  });
}

export function useAdminUserSessions(userId: string | null) {
  return useQuery({
    queryKey: ["admin-user-sessions", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_user_sessions" as never, {
        p_user_id: userId,
        p_limit: LIMITE_SESSIONI,
      } as never);
      if (error) throw error;
      return (data ?? []) as unknown as AdminUserSession[];
    },
    staleTime: 30_000,
  });
}

/** Revoca e blocco chiudono gli accessi veri (auth.sessions), non solo le righe dell'elenco. */
function dispositiviDisconnessi(n: number | undefined): string {
  const accessi = n ?? 0;
  if (accessi === 0) return "Nessun dispositivo era collegato.";
  return accessi === 1 ? "Disconnesso da 1 dispositivo." : `Disconnesso da ${accessi} dispositivi.`;
}

/** L'avviso generico dell'app è spento (meta.silent): qui c'è il motivo vero, e l'errore resta registrato. */
function avvisaErrore(titolo: string, errore: Error) {
  captureVelocityError("mutation", errore, { pagina: "admin/utenti" });
  toast.error(titolo, { description: errore.message });
}

async function impostaBlocco(v: { userId: string; blocked: boolean; reason?: string }) {
  const { data, error } = await supabase.rpc("admin_set_user_blocked" as never, {
    p_user_id: v.userId, p_blocked: v.blocked, p_reason: v.reason ?? null,
  } as never);
  if (error) throw error;
  const res = data as unknown as { error?: string; sessioni_chiuse?: number; accessi_chiusi?: number };
  if (res?.error) throw new Error(res.error);
  return res;
}

async function mandaPassword({ userId, rimanda }: { userId: string; rimanda?: boolean }) {
  const { error } = await supabase.functions.invoke("reset-customer-password", {
    // Con `rimanda` il server scrive un'email da primo accesso e rifiuta se intanto la persona è entrata.
    body: rimanda ? { userId, rimanda_accesso: true } : { userId },
  });
  if (error) throw new Error(await edgeErrorMessage(error, "Riprova fra poco."));
}

export interface EsitoInsieme { riusciti: number; falliti: Array<{ utente: AdminUserRow; motivo: string }>; saltati: AdminUserRow[] }
/** Dopo tanti errori di fila il guasto è generale: insistere non serve. */
const ERRORI_DI_FILA = 3;

/** Una persona alla volta, con gli stessi comandi della singola: controlli e registro restano quelli. */
export async function eseguiInsieme({ azione, utenti, motivo, onPasso, fermato }: {
  azione: AzioneInsieme; utenti: AdminUserRow[]; motivo: string; onPasso: (fatti: number) => void; fermato: () => boolean;
}): Promise<EsitoInsieme> {
  const esito: EsitoInsieme = { riusciti: 0, falliti: [], saltati: [] };
  let diFila = 0;
  for (const [i, utente] of utenti.entries()) {
    if (fermato() || diFila >= ERRORI_DI_FILA) { esito.saltati = utenti.slice(i); break; }
    try {
      if (azione === "rimanda") await mandaPassword({ userId: utente.id, rimanda: true });
      else await impostaBlocco({ userId: utente.id, blocked: azione === "blocca", reason: azione === "blocca" ? motivo.trim() || "Bloccato dall'amministratore" : undefined });
      esito.riusciti += 1;
      diFila = 0;
    } catch (e) {
      diFila += 1;
      captureVelocityError("mutation", e as Error, { pagina: "admin/utenti", azione: `insieme:${azione}` });
      esito.falliti.push({ utente, motivo: (e as Error)?.message || "Riprova fra poco." });
    }
    onPasso(i + 1);
  }
  return esito;
}

export function useAdminUserActions() {
  const queryClient = useQueryClient();

  // Si attende la rilettura: finché non arriva lo stato nuovo l'azione resta «in corso».
  // Il prefisso ["admin-users"] copre elenco, conteggi delle viste e scheda.
  const invalida = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
    queryClient.invalidateQueries({ queryKey: ["admin-user-sessions"] }),
    queryClient.invalidateQueries({ queryKey: ["admin-user-logins"] }),
    queryClient.invalidateQueries({ queryKey: ["admin-user-audit"] }),
  ]);

  const setBlocked = useMutation({
    mutationFn: impostaBlocco,
    onSuccess: async (res, v) => {
      toast.success(v.blocked ? "Utente bloccato" : "Utente sbloccato", {
        description: v.blocked && res?.accessi_chiusi ? dispositiviDisconnessi(res.accessi_chiusi) : undefined,
      });
      await invalida();
    },
    meta: { silent: true },
    onError: (e: Error) => avvisaErrore("Operazione non riuscita", e),
  });

  const revokeSessions = useMutation({
    mutationFn: async (v: { userId: string; sessionId?: string }) => {
      const { data, error } = await supabase.rpc("admin_revoke_user_sessions" as never, {
        p_user_id: v.userId, p_session_id: v.sessionId ?? null,
      } as never);
      if (error) throw error;
      return data as unknown as { sessioni_revocate?: number; accessi_chiusi?: number };
    },
    onSuccess: async (res) => {
      const n = res?.sessioni_revocate ?? 0;
      toast.success(n === 1 ? "1 sessione chiusa" : `${n} sessioni chiuse`, {
        description: dispositiviDisconnessi(res?.accessi_chiusi),
      });
      await invalida();
    },
    meta: { silent: true },
    onError: (e: Error) => avvisaErrore("Revoca non riuscita", e),
  });

  const resetPassword = useMutation({
    mutationFn: mandaPassword,
    onSuccess: (_, { rimanda }) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-user-audit"] });
      toast.success(rimanda ? "Accesso rimandato" : "Password cambiata", {
        description: rimanda ? "Le credenziali nuove stanno partendo via email." : "La nuova password sta partendo via email. Se non arriva, ripeti il reset.",
      });
    },
    meta: { silent: true },
    onError: (e: Error, { rimanda }) => avvisaErrore(rimanda ? "Accesso non rimandato" : "Reset non riuscito", e),
  });

  /**
   * Prima nome e telefono, poi l'email: è la credenziale di accesso e la cambia solo il server,
   * insieme su account e profilo. Se la seconda parte non riesce, la prima resta e lo si dice.
   */
  const correggi = useMutation({
    mutationFn: async ({ userId, prima, dopo }: { userId: string; prima: DatiContatti & { versione: number }; dopo: DatiContatti; maiEntrato: boolean }) => {
      const { data, error } = await supabase.rpc("admin_correggi_contatti" as never, {
        p_user_id: userId, p_nome: dopo.nome, p_cognome: dopo.cognome, p_telefono: dopo.telefono, p_versione: prima.versione,
      } as never);
      if (error) throw error;
      const salvati = !!(data as unknown as { modificato?: boolean })?.modificato;
      if (!emailCambiata(dopo, prima)) return { email: false };
      const { error: errore } = await supabase.functions.invoke("admin-manage-login", {
        body: { action: "change_email", user_id: userId, email: prima.email.trim().toLowerCase(), new_email: dopo.email.trim().toLowerCase() },
      });
      if (errore) {
        const motivo = await edgeErrorMessage(errore, "Riprova fra poco.");
        throw new Error(salvati ? `Gli altri dati sono salvati, l’email no: ${motivo}` : `L’email non è cambiata: ${motivo}`);
      }
      return { email: true };
    },
    onSuccess: (esito, { maiEntrato }) => {
      toast.success(esito.email ? "Email di accesso cambiata" : "Dati corretti", {
        description: !esito.email ? undefined : maiEntrato ? "Ora puoi rimandare l’accesso al nuovo indirizzo." : "Avvisa la persona: da adesso entra con il nuovo indirizzo.",
      });
    },
    meta: { silent: true },
    onError: (e: Error) => avvisaErrore("Correzione non completata", e),
    // Anche dopo un errore una parte può essere salvata: si rilegge sempre.
    onSettled: () => Promise.all([invalida(), queryClient.invalidateQueries({ queryKey: ["admin-user-contacts"] })]),
  });

  const insieme = useMutation({
    mutationFn: eseguiInsieme,
    meta: { silent: true },
    onError: (e: Error) => avvisaErrore("Operazione non completata", e),
    onSettled: invalida,
  });

  return { setBlocked, revokeSessions, resetPassword, correggi, insieme };
}
