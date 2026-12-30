/**
 * «Vedi come» (29/12/2026): l'amministratore vede il gestionale come una persona della sua azienda.
 *
 * L'identità la cambia il DATABASE, richiesta per richiesta (docs/2026-12-29-vedi-come-persona.md): qui c'è solo
 * l'intestazione `x-visita`. Menu, permessi e dati sono quindi quelli che la persona riceve davvero, non una
 * simulazione. Non c'entra con «Visualizza come» del superadmin, che resta com'era.
 */
export interface Visita {
  id: string;
  segreto: string;
  /** Il token dell'amministratore: la visita non ne ha uno della persona. */
  token: string;
  personaId: string;
  nome: string;
  /** L'utente come lo darebbe Supabase Auth alla persona. */
  utente: Record<string, unknown>;
  creato: number;
  fine: number;
  avvio: string;
  ritorno: string;
  /** Nella lingua di chi guarda: il gestionale intanto è in quella della persona. */
  testi: { fascia: string; fino: string; esci: string; bloccato: string; personale: string; personaleTitolo: string };
  readonly memoriaVera?: Storage;
}

declare global {
  interface Window { __EIC_VISITA__?: Visita }
}

export const CHIAVE_PASSAGGIO = "eic_visita_passaggio";
/** La visita aperta da questa scheda: chi torna all'accesso dell'amministratore la chiude sul server. */
export const CHIAVE_APERTA = "eic_visita_aperta";
export const CHIAVE_FINITA = "eic_visita_finita";
export const CHIAVE_PULIZIA = "eic_visita_da_pulire";

export function visitaInCorso(): Visita | null {
  return typeof window === "undefined" ? null : window.__EIC_VISITA__ ?? null;
}

/** Pagine fatte solo di cose personali: al loro posto una frase. Il database comunque non dà le righe. */
export function paginaPersonale(percorso: string): boolean {
  return /^\/(azienda|campo)\/(chat|silvio-ai|email|email-triage)(\/|$)/.test(percorso);
}
