// MP02 — Tipi condivisi per i tool.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface ToolCtx {
  supabase: SupabaseClient;
  company_id: string;
  user_id: string | null;
  employee_id: string | null;
  phone: string;
  role_grants: string[];
  locale: "it" | "en";
  soloMieiMagazzini?: boolean;
  waNumberId: string;
  sessionId: string | null;
  /** Verified inbound message ID, used for business-operation idempotency. */
  requestId?: string;
  sourceMessageId?: string;
  /** Durable whatsapp_operations.id, set by the server runner after claim.
   * Never supplied by model arguments; distinct actions can share one source. */
  actionId?: string;
  /** Testo di QUESTO messaggio (o trascrizione del vocale): per non fidarsi di un cantiere che la persona non ha nominato. */
  testoUtente?: string;
  /** I messaggi della persona poco prima, nella stessa conversazione ancora aperta: solo per riconoscere un cantiere già nominato. */
  testoUtentePrecedente?: string;
  sentAt?: string;
  transcript?: string;
  /** Identità verificate e vincolate al riepilogo del rapportino. */
  rapportinoPersoneIds?: readonly (string | null)[];
  /** Versione delle ore prima di una correzione confermata in chat. */
  rapportinoOrePrima?: readonly number[];
  kind: "operaio" | "ufficio" | "admin" | "unknown";
  /** Il file arrivato con questo messaggio, già salvato nel bucket (foto del DDT, foto di cantiere, vocale). */
  mediaCorrente?: { storagePath: string; url: string; tipo: string } | null;
}

export type ToolResult<T = unknown> =
  | { ok: true; data: T; user_message?: string }
  | { ok: false; error: string; user_message: string };

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  requires_grants: string[];
  /** Enforcement lato codice (MP-AIE allineamento risk-routing): se true il
   *  tool NON esegue su richiesta "fredda" — solo dopo un gesto esplicito
   *  dell'utente in QUESTO turno (bottone interattivo non-negativo o testo
   *  affermativo). Prima la conferma era affidata SOLO al prompt. */
  requires_confirmation?: boolean;
  handler: (ctx: ToolCtx, args: Record<string, unknown>) => Promise<ToolResult>;
}

export function errResult(error: string, userMessage: string): ToolResult<never> {
  return { ok: false, error, user_message: userMessage };
}

export function okResult<T>(data: T, userMessage?: string): ToolResult<T> {
  return { ok: true, data, user_message: userMessage };
}
