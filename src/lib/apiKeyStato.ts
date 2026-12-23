/**
 * Stato di una chiave di accesso e conteggio delle sue chiamate.
 *
 * Il server (`mcp_authorize_principal`) accetta una chiave solo finché chi l'ha creata è
 * amministratore, non è bloccato e l'azienda non ha messo in pausa i collegamenti: una chiave
 * «attiva» nell'elenco può quindi non rispondere più, e la pagina lo deve dire.
 */
import type { ApiKey } from "@/types/apiKeys";

const GIORNO = 24 * 60 * 60 * 1000;
/** Da quanti giorni prima si avvisa che la chiave sta per scadere. */
export const GIORNI_AVVISO_SCADENZA = 14;

export type StatoChiave = "scaduta" | "ferma" | "in_scadenza" | "mai_usata" | "attiva";

export interface AutoreChiave {
  id: string;
  nome: string;
  bloccato: boolean;
}

export function giorniAllaScadenza(scadenza: string | null, adesso = Date.now()): number | null {
  if (!scadenza) return null;
  return Math.ceil((new Date(scadenza).getTime() - adesso) / GIORNO);
}

export function statoChiave(
  chiave: Pick<ApiKey, "expires_at" | "last_used_at">,
  opzioni: { autore?: AutoreChiave; inPausa?: boolean; adesso?: number } = {},
): StatoChiave {
  const adesso = opzioni.adesso ?? Date.now();
  if (chiave.expires_at && new Date(chiave.expires_at).getTime() <= adesso) return "scaduta";
  if (opzioni.inPausa || opzioni.autore?.bloccato) return "ferma";
  const giorni = giorniAllaScadenza(chiave.expires_at, adesso);
  if (giorni !== null && giorni <= GIORNI_AVVISO_SCADENZA) return "in_scadenza";
  return chiave.last_used_at ? "attiva" : "mai_usata";
}

/** La chiave nuova dura quanto la vecchia, contando da adesso: copiare la data la farebbe nascere quasi scaduta. */
export function scadenzaSostituta(chiave: Pick<ApiKey, "expires_at" | "created_at">, adesso = Date.now()): string | null {
  if (!chiave.expires_at) return null;
  const durata = new Date(chiave.expires_at).getTime() - new Date(chiave.created_at).getTime();
  return new Date(adesso + Math.max(durata, GIORNO)).toISOString();
}

/** Toglie i «(rotata 1/2/2026)» che le sostituzioni passate aggiungevano al nome a ogni giro. */
export function nomeSenzaRotazioni(nome: string): string {
  return nome.replace(/(\s*\(rotata [^)]*\)?)+$/i, "").trim() || nome;
}

export interface ChiamataChiave {
  id: string;
  api_key_id: string | null;
  endpoint: string;
  status_code: number;
  created_at: string;
}

/** `mcp:cerca_commesse` → «cerca commesse». */
export function nomeStrumento(endpoint: string): string {
  return endpoint.replace(/^mcp:/, "").replace(/_/g, " ");
}

export const chiamataRiuscita = (codice: number) => codice >= 200 && codice < 400;

const giornoLocale = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Totali, un valore per ogni giorno del periodo (anche a zero) e gli strumenti più usati. */
export function riepilogoUtilizzo(chiamate: ChiamataChiave[], giorni: number, adesso = new Date()) {
  const perGiorno = new Map<string, { date: string; riuscite: number; fallite: number }>();
  for (let i = giorni - 1; i >= 0; i--) {
    const date = giornoLocale(new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate() - i, 12));
    perGiorno.set(date, { date, riuscite: 0, fallite: 0 });
  }
  const perStrumento = new Map<string, { strumento: string; totale: number; fallite: number }>();
  let riuscite = 0;
  for (const c of chiamate) {
    const ok = chiamataRiuscita(c.status_code);
    if (ok) riuscite++;
    const g = perGiorno.get(giornoLocale(new Date(c.created_at)));
    if (g) g[ok ? "riuscite" : "fallite"]++;
    const nome = nomeStrumento(c.endpoint);
    const s = perStrumento.get(nome) ?? { strumento: nome, totale: 0, fallite: 0 };
    s.totale++;
    if (!ok) s.fallite++;
    perStrumento.set(nome, s);
  }
  return {
    totale: chiamate.length,
    riuscite,
    fallite: chiamate.length - riuscite,
    giorni: [...perGiorno.values()],
    strumenti: [...perStrumento.values()].sort((a, b) => b.totale - a.totale),
  };
}

const nonChiudere = (e: Event) => e.preventDefault();

/** Da mettere sul DialogContent finché dentro c'è una chiave da copiare. */
export const FINESTRA_CON_CHIAVE = { onInteractOutside: nonChiudere, onEscapeKeyDown: nonChiudere };
