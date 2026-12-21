// Helper condivisi tra index.ts (server + tool scritti a mano) e silvioTools.ts
// (il ponte verso le RPC silvio_tool_*). Estratti da index.ts il 26/09/2026.
import { type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { domainError } from "./protocol.ts";
import type { Attore } from "./permessiStrumenti.ts";

export interface KeyCtx {
  /** Come ci si è autenticati: chiave API o token OAuth (grant). Decide su quale
   *  colonna di api_usage_log si scrive e si contano i limiti. */
  kind: "api_key" | "oauth";
  id: string;
  company_id: string | null;
  /** azienda = lavora su company_id; piattaforma = area superadmin (company_id
   *  NULL): consenso OAuth di piattaforma o chiave API senza azienda. */
  ambito: "azienda" | "piattaforma";
  /** Token OAuth dell'utente (solo collegamenti OAuth): per le funzioni che
   *  devono applicare le sue regole sulle righe. Mai registrato né restituito. */
  tokenUtente?: string;
  /** Azienda su cui sta lavorando questa chiamata (la mette resolveCompany). Serve al
   *  super admin che lavora su un'azienda non sua: vedi clienteUtente. */
  aziendaScheda?: string;
  /** request_id della chiamata in corso: chiave contro i doppioni per gli invii verso l'esterno. */
  requestId?: string;
  /** Chi ha collegato e cosa può fare nell'app (caricato a ogni richiesta). */
  attore?: Attore;
  /** Solo collegamenti OAuth: "consulente" | "proponi" | "operativo". Le chiavi
   *  API hanno scope assegnati a mano da un amministratore, senza livello —
   *  non accodano mai (vedi coda in index.ts). */
  livello?: string;
  name: string;
  scopes: string[];
  rate_limit_per_minute: number;
  rate_limit_per_day: number;
  /** Tetto giornaliero di azioni sensibili (invii reali, strumenti a costo AI):
   *  separato — e più basso — del rate limit generale. Vedi isSensitiveScope. */
  sensitive_actions_per_day: number;
  /** Chi ha emesso la chiave: le scritture che richiedono un autore
   *  (es. p_user_id delle RPC) vengono attribuite a lui. */
  created_by: string;
}

/** Uno scope "sensibile" = azione con invio reale o costo AI. Queste chiamate
 *  hanno un tetto giornaliero dedicato (KeyCtx.sensitive_actions_per_day), a
 *  parte dal rate limit generale, per contenere costi e abusi. */
export function isSensitiveScope(scope: string | null): boolean {
  return scope === "actions:sensitive" || scope === "email:send";
}

/** Strumento che chiede conferma esplicita e conta nel tetto delle azioni
 *  sensibili: gli invii, e le azioni di piattaforma che cambiano soldi o accessi
 *  (crea azienda, piano, crediti, stato). */
export function richiedeConferma(t: Pick<ToolDef, "scope" | "conferma">): boolean {
  return isSensitiveScope(t.scope) || t.conferma === true;
}

// Livello del connettore → scope. Rispecchia src/lib/aiConnector.ts: gli scope
// NON arrivano dal client (OAuth non ha scope personalizzati) ma si ricavano qui
// dal livello salvato nel grant, così non sono manomettibili.
const SCOPE_LETTURA = [
  "contacts:read", "opportunities:read", "tasks:read", "orders:read", "products:read",
  "quotes:read", "warehouse:read", "hr:read", "safety:read", "email:read", "appointments:read", "stats:read",
];
const SCOPE_AZIONI = [
  "contacts:write", "opportunities:write", "tasks:write", "orders:write", "products:write",
  "quotes:write", "warehouse:write", "hr:write", "appointments:write",
];
const SCOPE_SENSIBILI = ["actions:sensitive", "email:send"];

// Ambito piattaforma (area superadmin): in più platform:read, e platform:write
// coi livelli che scrivono. Rispecchiato in mcp_reserve_tool_call (database).
//
// "proponi" ottiene GLI STESSI scope di "operativo": lo strumento di scrittura
// resta visibile e autorizzato (altrimenti il connettore non lo vedrebbe
// nemmeno), ma non viene eseguito — l'intercettazione che lo accoda invece di
// chiamare tool.handler avviene in index.ts, PRIMA di arrivare qui.
export function scopesPerLivello(livello: string, invii: boolean, ambito: string = "azienda"): string[] {
  const piattaforma = ambito === "piattaforma";
  const lettura = piattaforma ? [...SCOPE_LETTURA, "platform:read"] : [...SCOPE_LETTURA];
  if (livello !== "operativo" && livello !== "proponi") return lettura;
  const azioni = piattaforma ? [...SCOPE_AZIONI, "platform:write"] : [...SCOPE_AZIONI];
  return invii ? [...lettura, ...azioni, ...SCOPE_SENSIBILI] : [...lettura, ...azioni];
}

/** L'azienda della piattaforma: il CRM, le email e il calendario del superadmin. */
export const PLATFORM_COMPANY_ID = "00000000-0000-0000-0000-000000000001";

export interface ToolDef {
  name: string;
  description: string;
  scope: string | null; // null = nessuno scope richiesto
  /** Chiede confirmed=true e conta come azione sensibile (vedi richiedeConferma). */
  conferma?: boolean;
  /** _meta in più per i client (es. «openai/fileParams» di ChatGPT per ricevere i file della chat). */
  meta?: Record<string, unknown>;
  inputSchema: Record<string, unknown>;
  handler: (admin: SupabaseClient, ctx: KeyCtx, args: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Convenzione per un futuro strumento "massivo" (scrive su più righe/destinatari
 * indipendenti in una sola chiamata, non le righe di UN documento come
 * crea_bozza_fattura): deve accettare un parametro booleano `dry_run` nel suo
 * inputSchema e, se true, calcolare e restituire cosa farebbe (quante righe,
 * quali destinatari) SENZA scrivere né inviare nulla — nessuna riga nuova,
 * nessuna chiamata a sendEmailUnified o equivalente. 11/12/2026: nessuno
 * strumento registrato oggi è "massivo" in questo senso (righe/voci di un solo
 * documento non contano); questa è la regola per quando ne arriverà uno.
 */

/** Errore "di dominio" da mostrare all'AI (non un bug del server). */
export class ToolError extends Error {}

export function assertToolSucceeded(value: unknown): void {
  const error = domainError(value);
  if (error) throw new ToolError(error);
}

/** Service-role handlers must recheck the human actor, not only the stored key. */
export async function authorizePrincipal(admin: SupabaseClient, ctx: KeyCtx): Promise<void> {
  const { data, error } = await admin.rpc("mcp_authorize_principal", { p_kind: ctx.kind, p_id: ctx.id });
  if (error || data !== true) throw new ToolError("Collegamento non autorizzato: verifica revoca, scadenza e permessi dell'amministratore.");
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function hasScope(ctx: KeyCtx, scope: string | null): boolean {
  if (!scope) return true;
  const scopes = ctx.scopes ?? [];
  if (scopes.includes("*")) return true;
  if (scopes.includes(scope)) return true;
  // "contacts:write" implica anche "contacts:read"
  const [res, action] = scope.split(":");
  return action === "read" && scopes.includes(`${res}:write`);
}

export function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}
export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}
export function intLimit(v: unknown, def: number, max: number): number {
  const n = typeof v === "number" ? Math.floor(v) : def;
  return Math.min(Math.max(n > 0 ? n : def, 1), max);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Risolve l'azienda su cui operare: chiave scoped → la sua; piattaforma → arg. */
export async function resolveCompany(
  admin: SupabaseClient,
  ctx: KeyCtx,
  args: Record<string, unknown>,
): Promise<{ id: string; name: string }> {
  const azienda = await aziendaRichiesta(admin, ctx, args);
  ctx.aziendaScheda = azienda.id;
  return azienda;
}

/** Errori del database e delle funzioni interne, in parole che l'assistente può riferire
 *  all'utente. Prima arrivavano così com'erano: inglese, nomi di funzioni, codici. */
export function erroreLeggibile(testo: string): string {
  const t = testo.trim();
  const noti: [RegExp, string][] = [
    [/authenticated resource-aware reader required|privileged operation requires a resource-aware adapter/i,
      "Operazione non riuscita per una regola di accesso del gestionale: non è stato salvato niente. Segnalalo all'assistenza."],
    [/quote not found or access denied/i, "Preventivo non trovato, oppure non hai il permesso di modificarlo."],
    [/^quote permission denied$/i, "Non hai il permesso di lavorare sui preventivi."],
    [/company access denied|^accesso negato$/i, "Non hai accesso a questa azienda o a questo dato."],
    [/actor unavailable/i, "Utente del collegamento non riconosciuto: ricollega l'assistente dalle Impostazioni."],
    [/permission denied for|new row violates row-level security|violates row-level security/i,
      "Non hai il permesso per questa operazione: non è stato salvato niente."],
    [/duplicate key value/i, "Esiste già un elemento uguale: non è stato creato un doppione."],
    [/violates foreign key constraint/i, "Uno degli elementi indicati non esiste più o non appartiene a questa azienda."],
    [/violates check constraint|violates not-null constraint|invalid input (syntax|value)/i,
      "Uno dei valori indicati non è ammesso: controlla i dati e riprova."],
    [/statement timeout|canceling statement/i, "Il gestionale ha impiegato troppo: riprova tra poco."],
    [/^errore \d+ da [a-z0-9-]+$/i, "Il gestionale non ha completato l'operazione: riprova tra poco."],
  ];
  for (const [forma, messaggio] of noti) if (forma.test(t)) return messaggio;
  return t;
}

async function aziendaRichiesta(
  admin: SupabaseClient,
  ctx: KeyCtx,
  args: Record<string, unknown>,
): Promise<{ id: string; name: string }> {
  if (ctx.company_id) {
    const { data } = await admin.from("companies").select("id, name").eq("id", ctx.company_id).maybeSingle();
    if (!data) throw new ToolError("Azienda della chiave non trovata");
    if (args.company !== undefined) {
      const richiesta = str(args.company)?.normalize("NFC").toLowerCase();
      if (!richiesta || /^(piattaforma|platform|superadmin)$/.test(richiesta) ||
          (richiesta !== data.id.toLowerCase() && richiesta !== data.name?.trim().normalize("NFC").toLowerCase())) {
        throw new ToolError("Destinazione diversa dal collegamento attivo. Verifica guida_piattaforma, poi seleziona l’impresa corretta in EIC e autorizza il collegamento per quella impresa.");
      }
    }
    return data as { id: string; name: string };
  }
  const raw = str(args.company);
  if (!raw) {
    const elenco = hasScope(ctx,"platform:read") ? "aziende_piattaforma" :
      hasScope(ctx,"companies:read") ? "lista_aziende" : "guida_piattaforma";
    throw new ToolError(`Indica company (nome o UUID, oppure piattaforma per il CRM EIC). Consulta ${elenco}.`);
  }
  if (/^(piattaforma|platform|superadmin)$/i.test(raw)) {
    const { data } = await admin.from("companies").select("id, name").eq("id", PLATFORM_COMPANY_ID).maybeSingle();
    if (!data) throw new ToolError("Azienda della piattaforma non trovata");
    return data as { id: string; name: string };
  }
  if (UUID_RE.test(raw)) {
    const { data } = await admin.from("companies").select("id, name").eq("id", raw).maybeSingle();
    if (!data) throw new ToolError(`Nessuna azienda con id ${raw}`);
    return data as { id: string; name: string };
  }
  const { data: matches } = await admin.from("companies").select("id, name").ilike("name", `%${raw}%`).limit(5);
  if (!matches || matches.length === 0) throw new ToolError(`Nessuna azienda che contenga "${raw}" nel nome`);
  if (matches.length > 1) {
    throw new ToolError(`Più aziende corrispondono a "${raw}": ${matches.map((m) => m.name).join(", ")}. Specifica meglio o usa l'UUID.`);
  }
  return matches[0] as { id: string; name: string };
}

export const cursoreSchema = {
  type: "integer", minimum: 0, maximum: 2147483000,
  description: "Posizione restituita in prossimo_cursore. Mantieni gli stessi filtri fino a null.",
};

export function pagina(args: Record<string, unknown>, limite: number) {
  const inizio = typeof args.cursore === "number" ? args.cursore : 0;
  if (!Number.isSafeInteger(inizio) || inizio < 0 || inizio > cursoreSchema.maximum) throw new ToolError("Cursore non valido");
  return {
    inizio, fine: inizio + limite,
    estrai<T>(righe: T[]) {
      return {
        righe: righe.slice(0, limite),
        prossimo_cursore: righe.length > limite ? inizio + limite : null,
      };
    },
  };
}

export function dataReale(data: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const d = new Date(data + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === data;
}
