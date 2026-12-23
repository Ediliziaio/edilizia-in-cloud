/**
 * Le regole degli allarmi «servizio email fermo» e «funzione ferma» (22/12/2026).
 * Modulo puro: niente rete. I conteggi li fa `ops_guasti_dati()`, qui si decide
 * cosa è un guasto e cosa lo prova rientrato. Le cause degli errori email sono
 * le stesse della pagina «Salute piattaforma» (_shared/causeEmail.ts), e la
 * regola di «servizio fermo» è quella di flussiEmail.
 *
 * Perché esiste: dal 22/11 al 21/12 il piano Elastic era scaduto (1.391 email
 * fallite) e il rapporto del mattino, che lo avrebbe detto, partiva dallo stesso
 * Elastic. elastic-email-esiti ha risposto 502 per 26 ore senza un avviso.
 */
import {
  type CausaEmail, causaEmail, DELL_ACCOUNT, eGuasto, GUASTI_DI_FILA, GUASTI_PER_MINUTI, messaggioEmail,
} from "../_shared/causeEmail.ts";

/** Una funzione è ferma con tante chiamate tutte fallite, lungo almeno tante ore. */
export const CHIAMATE_FALLITE_MINIME = 3;
export const FUNZIONE_FERMA_DA_ORE = 2;
/** Oltre, il guasto di una funzione è troppo vecchio per aprire un allarme nuovo. */
export const FUNZIONE_ULTIMO_FALLIMENTO_ORE = 24;
/** Sonde già coperte dall'allarme AI. */
export const SONDE_ESCLUSE = new Set(["openrouter-sonda"]);

export interface GruppoErroreEmail {
  errore: string | null;
  /** Righe fallite dopo l'ultimo invio riuscito. */
  n: number;
  /** Le aziende colpite (bastano le prime tre); «piattaforma» per gli invii nostri. */
  aziende: string[];
  primo: string;
  ultimo: string;
}

export interface DatiProvider {
  provider: string;
  stream: string;
  ultimo_riuscito: string | null;
  falliti: GruppoErroreEmail[];
}

export interface DatiFunzione {
  funzione: string;
  /** Chiamate con status >= 500 dopo l'ultima riuscita. */
  falliti: number;
  primo_fallito: string | null;
  ultimo_fallito: string | null;
  ultimo_riuscito: string | null;
  ultimo_status: number | null;
  ultimo_errore: string | null;
}

export interface DatiGuasti {
  email: DatiProvider[];
  funzioni: DatiFunzione[];
}

export type TipoGuasto = "email" | "funzione";

export interface Guasto {
  tipo: TipoGuasto;
  servizio: string;
  stream: string;
  motivo: "non_spedisce" | "ferma";
  causa: CausaEmail | null;
  ultimo: string;
  conteggio: number;
  /** Già mascherato e breve. */
  dettaglio: string;
}

export interface AllarmeGuasto {
  id: string;
  tipo: TipoGuasto;
  servizio: string;
  stream: string;
  motivo: string;
  causa: string | null;
  aperto_il: string;
  ultima_vista: string;
  conteggio: number;
  ultimo_dettaglio: string | null;
}

const ORA = 3_600_000;
const t = (iso: string | null) => (iso ? Date.parse(iso) : NaN);

function guastoEmail(p: DatiProvider): Guasto | null {
  const veri = p.falliti
    .map((g) => ({ ...g, causa: causaEmail(g.errore) }))
    .filter((g) => eGuasto(g.causa));
  if (!veri.length) return null;
  const totale = veri.reduce((n, g) => n + g.n, 0);
  const account = veri.some((g) => DELL_ACCOUNT.has(g.causa));
  // Il dominio non verificato è di un'azienda sola: per il servizio ne servono due.
  const diUnaSola = veri.every((g) => g.causa === "dominio") && new Set(veri.flatMap((g) => g.aziende)).size < 2;
  const durata = Math.max(...veri.map((g) => t(g.ultimo))) - Math.min(...veri.map((g) => t(g.primo)));
  if (!account && (totale < GUASTI_DI_FILA || diUnaSola || durata < GUASTI_PER_MINUTI * 60_000)) return null;
  const principale = [...veri].sort((a, b) =>
    Number(DELL_ACCOUNT.has(b.causa)) - Number(DELL_ACCOUNT.has(a.causa)) || b.n - a.n)[0];
  return {
    tipo: "email",
    servizio: p.provider,
    stream: p.stream,
    motivo: "non_spedisce",
    causa: principale.causa,
    ultimo: veri.reduce((m, g) => (t(g.ultimo) > t(m) ? g.ultimo : m), veri[0].ultimo),
    conteggio: totale,
    dettaglio: messaggioEmail(principale.errore).slice(0, 200),
  };
}

function guastoFunzione(f: DatiFunzione, adesso: Date): Guasto | null {
  if (SONDE_ESCLUSE.has(f.funzione) || !f.primo_fallito || !f.ultimo_fallito) return null;
  if (f.falliti < CHIAMATE_FALLITE_MINIME) return null;
  // Dal primo all'ultimo fallimento, non dal primo a adesso: pochi tentativi di fila non sono un guasto.
  if (t(f.ultimo_fallito) - t(f.primo_fallito) < FUNZIONE_FERMA_DA_ORE * ORA) return null;
  if (adesso.getTime() - t(f.ultimo_fallito) > FUNZIONE_ULTIMO_FALLIMENTO_ORE * ORA) return null;
  return {
    tipo: "funzione",
    servizio: f.funzione,
    stream: "",
    motivo: "ferma",
    causa: null,
    ultimo: f.ultimo_fallito,
    conteggio: f.falliti,
    dettaglio: [
      f.ultimo_status ? `HTTP ${f.ultimo_status}` : null,
      f.ultimo_errore ? messaggioEmail(f.ultimo_errore).slice(0, 150) : null,
    ].filter(Boolean).join(": ") || "errore senza dettaglio",
  };
}

/**
 * I guasti di adesso, e gli allarmi aperti che hanno una prova di rientro: un
 * invio o una chiamata riuscita DOPO l'ultimo fallimento visto. Il silenzio non
 * prova niente: senza quella riuscita l'allarme resta aperto.
 */
export function valutaGuasti(
  dati: DatiGuasti,
  aperti: AllarmeGuasto[],
  adesso: Date,
): { guasti: Guasto[]; rientri: Array<{ allarme: AllarmeGuasto; riuscito_il: string }> } {
  const guasti = [
    ...dati.email.map(guastoEmail),
    ...dati.funzioni.map((f) => guastoFunzione(f, adesso)),
  ].filter((g): g is Guasto => g !== null);

  const rientri: Array<{ allarme: AllarmeGuasto; riuscito_il: string }> = [];
  for (const a of aperti) {
    if (guasti.some((g) => g.tipo === a.tipo && g.servizio === a.servizio && g.stream === a.stream)) continue;
    const riuscito = a.tipo === "email"
      ? dati.email.find((p) => p.provider === a.servizio && p.stream === a.stream)?.ultimo_riuscito
      : dati.funzioni.find((f) => f.funzione === a.servizio)?.ultimo_riuscito;
    if (riuscito && t(riuscito) > t(a.ultima_vista)) rientri.push({ allarme: a, riuscito_il: riuscito });
  }
  return { guasti, rientri };
}
