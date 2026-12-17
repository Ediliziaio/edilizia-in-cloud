/**
 * Dalla segnalazione all'attività (§8 del master prompt): chi vede un problema in «Da verificare oggi»
 * lo prende in carico con un'attività già compilata — cosa si è visto (il valore iniziale), cosa
 * escludere, chi interviene, quando ricontrollare. La stessa segnalazione non chiede una seconda
 * attività finché la prima è aperta e non scaduta: si dice che è già in corso e scende in fondo.
 *
 * Il riconoscimento usa un titolo fisso per tipo di problema, non il titolo della segnalazione,
 * che contiene numeri («12 lead senza risposta») e cambierebbe da un giorno all'altro.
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

export function noteSeguito(s: Segnalazione, oggi = new Date()) {
  const verifica = giornoVerifica(s, oggi);
  return [
    `Visto il ${dataBreve(giornoIso(oggi))}: ${s.osservato}${s.confronto ? ` (${s.confronto})` : ""}.`,
    `Possibile causa: ${s.spiegazione}.`,
    `Prima escludere: ${s.escludere}.`,
    `Cosa fare: ${s.azione}. Chi: ${s.responsabile}.`,
    `Il ${dataBreve(verifica)} ricontrollare lo stesso numero e scrivere qui il valore aggiornato.`,
  ].join("\n");
}

export const linkSeguito = (s: Segnalazione, oggi = new Date(), resta = "") =>
  linkAttivita(s.company_id, titoloSeguito(s), resta, { note: noteSeguito(s, oggi), entro: giornoVerifica(s, oggi) });

/** L'attività da fare già aperta per questa segnalazione, se c'è. */
export function seguitoAperto(s: Segnalazione, attivita: readonly AttivitaAgenzia[]): AttivitaAgenzia | null {
  const titolo = titoloSeguito(s).trim().toLocaleLowerCase("it");
  return attivita.find((a) => a.fatta_il === null && a.company_id === s.company_id && a.titolo.trim().toLocaleLowerCase("it") === titolo) ?? null;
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
