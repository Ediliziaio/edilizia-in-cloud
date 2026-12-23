/**
 * Dalla segnalazione all'attività (§8 del master prompt): chi vede un problema in «Da verificare oggi»
 * lo prende in carico con un'attività già compilata — cosa si è visto (il valore iniziale), cosa
 * escludere, chi interviene, quando ricontrollare. La stessa segnalazione non chiede una seconda
 * attività finché la prima è aperta e non scaduta: si dice che è già in corso e scende in fondo.
 *
 * Il riconoscimento usa la segnalazione salvata sull'attività (colonna `segnalazione`, proposta
 * 20300119110000, con un indice unico sulle aperte). Le attività di prima non la hanno: per quelle
 * resta il titolo fisso per tipo di problema, che il titolo ritoccato a mano però non riconosce.
 */
import { giornoIso, dataBreve } from "@/lib/periodoReport";
import { linkAttivita, type AttivitaAgenzia } from "./lavoro";
import type { Segnalazione } from "./segnalazioni";

const TITOLI: Record<string, string> = {
  meta: "Rifare il collegamento Meta",
  "spesa-senza-lead": "Capire perché la spesa non porta lead nel CRM",
  "senza-risposta": "Far richiamare i lead senza risposta",
  lenti: "Accorciare il tempo del primo contatto",
  "calo-lead": "Capire il calo dei lead",
  fermo: "Capire perché non arrivano lead",
};

/** Il tipo di problema, dalla seconda parte dell'id (`<azienda>:<tipo>`). */
export const tipoProblema = (s: Pick<Segnalazione, "id">) => s.id.slice(s.id.indexOf(":") + 1);

export const titoloSeguito = (s: Pick<Segnalazione, "id" | "titolo">) => TITOLI[tipoProblema(s)] ?? s.titolo;

/** Quando ricontrollare: domani se è urgente, fra tre giorni altrimenti. */
export function giornoVerifica(s: Pick<Segnalazione, "grave">, oggi = new Date()) {
  return giornoIso(new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() + (s.grave ? 1 : 3)));
}

export function noteSeguito(s: Segnalazione, oggi = new Date(), referente: string | null = null) {
  const verifica = giornoVerifica(s, oggi);
  return [
    `Visto il ${dataBreve(giornoIso(oggi))}: ${s.osservato}${s.confronto ? ` (${s.confronto})` : ""}.`,
    `Possibile causa: ${s.spiegazione}.`,
    `Prima escludere: ${s.escludere}.`,
    `Cosa fare: ${s.azione}. Chi: ${referente ?? "il referente del cliente"} (intervento: ${s.responsabile}).`,
    `Il ${dataBreve(verifica)} ricontrollare lo stesso numero e scrivere qui il valore aggiornato.`,
  ].join("\n");
}

export const linkSeguito = (s: Segnalazione, oggi = new Date(), resta = "", referente: string | null = null) =>
  linkAttivita(s.company_id, titoloSeguito(s), resta, { note: noteSeguito(s, oggi, referente), entro: giornoVerifica(s, oggi), segnalazione: tipoProblema(s) });

/** L'attività da fare già aperta per questa segnalazione, se c'è. */
export function seguitoAperto(s: Segnalazione, attivita: readonly AttivitaAgenzia[]): AttivitaAgenzia | null {
  const tipo = tipoProblema(s), titolo = titoloSeguito(s).trim().toLocaleLowerCase("it");
  const aperte = attivita.filter((a) => a.fatta_il === null && a.company_id === s.company_id);
  return aperte.find((a) => a.segnalazione === tipo)
    ?? aperte.find((a) => !a.segnalazione && a.titolo.trim().toLocaleLowerCase("it") === titolo) ?? null;
}

/** In carico: c'è un'attività aperta e la sua scadenza non è passata. Una in ritardo non copre niente. */
export function inCarico(s: Segnalazione, attivita: readonly AttivitaAgenzia[], oggi = new Date()) {
  const a = seguitoAperto(s, attivita);
  return a !== null && (a.scadenza === null || a.scadenza >= giornoIso(oggi));
}

/** Prima quelle che nessuno ha preso in carico, nello stesso ordine di urgenza; poi quelle già in corso. */
export function ordinaPerSeguito(voci: readonly Segnalazione[], attivita: readonly AttivitaAgenzia[], oggi = new Date()) {
  const fatte = new Set(voci.filter((s) => inCarico(s, attivita, oggi)).map((s) => s.id));
  return [...voci.filter((s) => !fatte.has(s.id)), ...voci.filter((s) => fatte.has(s.id))];
}

/** Il tipo di problema di un'attività nata da una segnalazione, dal suo titolo. Null per le attività scritte a mano. */
export function tipoDaAttivita(a: Pick<AttivitaAgenzia, "titolo" | "segnalazione">): string | null {
  if (a.segnalazione) return a.segnalazione;
  const t = a.titolo.trim().toLocaleLowerCase("it");
  return Object.entries(TITOLI).find(([, titolo]) => titolo.toLocaleLowerCase("it") === t)?.[0] ?? null;
}

/** Il valore di allora, dalla prima riga degli appunti scritti da «Crea attività». */
export function valoreIniziale(note: string | null): string | null {
  const m = note?.match(/^Visto il ([^:]+): (.+?)\.?$/m);
  return m ? `il ${m[1]}: ${m[2]}` : null;
}

export interface Verifica { tipo: string; allora: string | null; oggi: string | null; risolto: boolean }

/**
 * Valore iniziale, valore aggiornato e risultato (§8): per un'attività aperta nata da una segnalazione,
 * la segnalazione dello stesso tipo e cliente calcolata adesso. Se oggi non scatta più, il problema
 * sembra risolto: lo si dice, e l'attività si chiude a mano (può essere sparito per altri motivi).
 */
export function verificaAttivita(a: AttivitaAgenzia, adesso: readonly Segnalazione[], clientiVisti: ReadonlySet<string>): Verifica | null {
  const tipo = tipoDaAttivita(a);
  if (!tipo || a.fatta_il !== null || !clientiVisti.has(a.company_id)) return null;
  const s = adesso.find((x) => x.company_id === a.company_id && tipoProblema(x) === tipo);
  return { tipo, allora: valoreIniziale(a.note), oggi: s ? `${s.osservato}${s.confronto ? ` (${s.confronto})` : ""}` : null, risolto: !s };
}
