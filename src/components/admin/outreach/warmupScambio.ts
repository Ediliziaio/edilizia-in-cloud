/**
 * Lo scambio di warm-up tra le caselle, letto dal registro dei giri
 * (`outreach_runs`, funzione `outreach-warmup`). Il cron gira una volta all'ora,
 * dalle 6:13 alle 15:13 UTC, lun–ven: dieci giri al giorno.
 *
 * `spam_recuperate` e `lette` li produce solo l'engagement, che lavora sulle
 * caselle Gmail/Outlook collegate con OAuth: su un pool tutto SMTP restano a zero
 * per costruzione, e zero NON vuol dire «niente nello spam».
 */

export const GIRI_AL_GIORNO = 10;

export interface GiroWarmup {
  started_at: string;
  errore: string | null;
  esito: {
    boxes?: number; pairs?: number; sent?: number; failed?: number; replied?: number;
    spam_recuperate?: number; lette?: number; engage_errori?: unknown[];
    /** il giro si è chiuso prima di finire, per non farsi ritirare dal runtime */
    interrotto?: boolean;
  } | null;
}

export interface GiornoScambio {
  giorno: string;
  giri: number;
  giriInErrore: number;
  /** giri chiusi prima di finire (tetto di tempo) */
  interrotti: number;
  inviate: number;
  fallite: number;
  risposte: number;
  dalloSpam: number;
  lette: number;
  erroriLettura: number;
}

/** yyyy-mm-dd a Roma: il giorno in cui l'ha visto chi guarda la pagina. */
function giornoRoma(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
}

/** Giri raggruppati per giorno, dal più recente. */
export function scambioPerGiorno(giri: GiroWarmup[]): GiornoScambio[] {
  const per = new Map<string, GiornoScambio>();
  for (const g of giri) {
    const k = giornoRoma(g.started_at);
    const d = per.get(k) ?? { giorno: k, giri: 0, giriInErrore: 0, interrotti: 0, inviate: 0, fallite: 0, risposte: 0, dalloSpam: 0, lette: 0, erroriLettura: 0 };
    const e = g.esito ?? {};
    d.giri++;
    if (g.errore) d.giriInErrore++;
    if (e.interrotto) d.interrotti++;
    d.inviate += Number(e.sent ?? 0);
    d.fallite += Number(e.failed ?? 0);
    d.risposte += Number(e.replied ?? 0);
    d.dalloSpam += Number(e.spam_recuperate ?? 0);
    d.lette += Number(e.lette ?? 0);
    d.erroriLettura += Array.isArray(e.engage_errori) ? e.engage_errori.length : 0;
    per.set(k, d);
  }
  return [...per.values()].sort((a, b) => b.giorno.localeCompare(a.giorno));
}

export interface RiassuntoScambio {
  giorni: number;
  inviate: number;
  fallite: number;
  risposte: number;
  /** risposte su inviate, in % intera */
  tassoRisposta: number;
  dalloSpam: number;
  giriInErrore: number;
  mediaAlGiorno: number;
  /** giri previsti che non sono nel registro */
  giriSaltati: number;
  interrotti: number;
}

/** Ora UTC del primo giro (6:13) e minuto: il giro h è atteso da h:13 + qualche minuto. */
const PRIMA_ORA_UTC = 6;
const MINUTO_GIRO = 13;

/**
 * Quanti giri doveva avere `giorno` (yyyy-mm-dd), visto `adesso`: 10 nei feriali
 * passati, 0 nel fine settimana, oggi quelli il cui orario è passato da almeno
 * cinque minuti (un giro dura uno-due minuti).
 */
export function giriAttesi(giorno: string, adesso: Date = new Date()): number {
  const [a, m, g] = giorno.split("-").map(Number);
  const dow = new Date(Date.UTC(a, m - 1, g)).getUTCDay();
  if (dow === 0 || dow === 6) return 0;
  const oggi = adesso.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  if (giorno < oggi) return GIRI_AL_GIORNO;
  if (giorno > oggi) return 0;
  const minuti = adesso.getUTCHours() * 60 + adesso.getUTCMinutes() - (PRIMA_ORA_UTC * 60 + MINUTO_GIRO + 5);
  return minuti < 0 ? 0 : Math.min(GIRI_AL_GIORNO, Math.floor(minuti / 60) + 1);
}

/** Giri previsti e non registrati in un giorno: un giro ritirato a metà non lascia traccia. */
export function giriMancanti(d: GiornoScambio, adesso: Date = new Date()): number {
  return Math.max(0, giriAttesi(d.giorno, adesso) - d.giri);
}

/** Totali sugli ultimi `n` giorni con almeno un giro. */
export function riassuntoScambio(giorni: GiornoScambio[], n = 7, adesso: Date = new Date()): RiassuntoScambio {
  const ultimi = giorni.slice(0, n);
  const somma = (f: (g: GiornoScambio) => number) => ultimi.reduce((a, g) => a + f(g), 0);
  const inviate = somma((g) => g.inviate);
  const risposte = somma((g) => g.risposte);
  return {
    giorni: ultimi.length,
    inviate,
    fallite: somma((g) => g.fallite),
    risposte,
    tassoRisposta: inviate > 0 ? Math.round((risposte / inviate) * 100) : 0,
    dalloSpam: somma((g) => g.dalloSpam),
    giriInErrore: somma((g) => g.giriInErrore),
    mediaAlGiorno: ultimi.length ? Math.round(inviate / ultimi.length) : 0,
    giriSaltati: somma((g) => giriMancanti(g, adesso)),
    interrotti: somma((g) => g.interrotti),
  };
}

/**
 * Lo scambio è fermo? Nei giorni feriali, dopo l'ultimo giro previsto (le 15:13
 * UTC), deve esserci almeno un giro di oggi; prima delle 6:13 UTC si guarda il
 * giorno feriale precedente. Restituisce il motivo, o null se va.
 */
export function scambioFermo(giorni: GiornoScambio[], adesso: Date = new Date()): string | null {
  if (giorni.length === 0) return "nessun giro di warm-up registrato";
  const ultimo = giorni[0].giorno;
  // Ultimo giorno feriale che doveva avere giri, a Roma.
  const d = new Date(adesso);
  const oraUtc = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (oraUtc < 6.5) d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  const atteso = d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  if (ultimo < atteso) return `l'ultimo giro è del ${ultimo.split("-").reverse().join("/")}`;
  return null;
}
