import { callStatus, completePhone, type CentralinoCall } from "@/lib/centralinoCalls";
import { normalizzaTelefono } from "@/lib/sms-utils";

/** Stesso numero, stessa scrittura: «333 1234567», «0039333…» e «+39333…» sono la stessa persona. */
export function numeroPulito(valore: string | null | undefined) {
  const { e164, valido } = normalizzaTelefono((valore ?? "").trim().replace(/^00(?=\d)/, "+"));
  return valido ? e164 : completePhone(valore);
}

/** Giorni in cui una chiamata persa resta fra le cose da gestire: copre anche il fine settimana. */
export const GIORNI_CHIAMATE_PERSE = 3;
const persa = (call: CentralinoCall) => ["Senza risposta", "Occupato"].includes(callStatus(call.status));

export type ChiamataPersa = { call: CentralinoCall; volte: number };

/**
 * Chi ha chiamato senza trovare risposta e non è ancora stato sentito.
 * Lo stesso numero compare una volta sola; sparisce quando una telefonata successiva,
 * in entrata o in uscita, è andata a buon fine, se un richiamo è stato chiuso dopo la
 * chiamata, o se c'è già un richiamo aperto per lui.
 */
export function chiamatePerse(
  calls: CentralinoCall[], giaInCoda: (string | null)[] = [],
  giaSentiti: { numero: string; quando: number }[] = [], adesso = Date.now(),
): ChiamataPersa[] {
  const dal = adesso - GIORNI_CHIAMATE_PERSE * 86_400_000;
  const inCoda = new Set(giaInCoda.map(numeroPulito).filter(Boolean));
  const sentiti = new Map<string, number>();
  for (const { numero, quando } of giaSentiti) sentiti.set(numero, Math.max(sentiti.get(numero) ?? 0, quando));
  for (const call of calls) {
    const numero = numeroPulito(call.number);
    if (!numero || !["Completata", "In corso"].includes(callStatus(call.status))) continue;
    sentiti.set(numero, Math.max(sentiti.get(numero) ?? 0, Date.parse(call.date)));
  }
  const righe = new Map<string, ChiamataPersa>();
  for (const call of [...calls].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
    const quando = Date.parse(call.date);
    if (call.direction !== "inbound" || !persa(call) || quando < dal) continue;
    const numero = numeroPulito(call.number);
    if (numero && (inCoda.has(numero) || (sentiti.get(numero) ?? 0) > quando)) continue;
    const chiave = numero || call.id;
    const riga = righe.get(chiave);
    if (riga) riga.volte += 1;
    else righe.set(chiave, { call, volte: 1 });
  }
  return [...righe.values()];
}

const giornoRoma = (data: Date) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(data);

/** «Oggi 14:56», «Ieri 09:25», «19 dic 09:25» (con l'anno se non è quello corrente). */
export function quandoChiamata(iso: string, lingua = "it-IT", adesso = new Date()) {
  const data = new Date(iso);
  if (!Number.isFinite(data.getTime())) return "—";
  const ora = new Intl.DateTimeFormat(lingua, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(data);
  const distanza = giorniTra(giornoRoma(data), giornoRoma(adesso));
  if (distanza === 0) return `Oggi ${ora}`;
  if (distanza === 1) return `Ieri ${ora}`;
  const stessoAnno = giornoRoma(data).slice(0, 4) === giornoRoma(adesso).slice(0, 4);
  return `${new Intl.DateTimeFormat(lingua, {
    day: "numeric", month: "short", ...(stessoAnno ? {} : { year: "numeric" }), timeZone: "Europe/Rome",
  }).format(data)} ${ora}`;
}

function giorniTra(da: string, a: string) {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${da}T12:00:00Z`)) / 86_400_000);
}

export type Scadenza = { testo: string; tono: "scaduto" | "oggi" | "futuro" };
export function scadenzaRichiamo(dueDate: string | null, lingua = "it-IT", adesso = new Date()): Scadenza | null {
  if (!dueDate) return null;
  const giorno = dueDate.slice(0, 10);
  const distanza = giorniTra(giornoRoma(adesso), giorno);
  if (Number.isNaN(distanza)) return null;
  if (distanza < 0) return { tono: "scaduto", testo: distanza === -1 ? "Scaduto ieri" : `Scaduto da ${-distanza} giorni` };
  if (distanza === 0) return { tono: "oggi", testo: "Entro oggi" };
  if (distanza === 1) return { tono: "futuro", testo: "Entro domani" };
  return { tono: "futuro", testo: `Entro il ${new Intl.DateTimeFormat(lingua, { day: "numeric", month: "short", timeZone: "Europe/Rome" }).format(new Date(`${giorno}T12:00:00Z`))}` };
}

/** Nome e motivo scritti dall'assistente nell'attività di richiamo. */
export function datiRichiamo(title: string, notes: string | null) {
  const nome = title.replace(/\s*\(assistente AI\)\s*$/i, "").replace(/^Richiamare\s+/i, "").trim() || title;
  const richiesta = notes?.split("\n\nEsito richiamo (", 1)[0] ?? "";
  const motivo = richiesta.match(/^Motivo:[ \t]*([^\r\n]+)$/im)?.[1].trim() || null;
  const esiti = [...(notes ?? "").matchAll(/^Esito richiamo \(([^)]+)\) — ([^\r\n]+)$/gm)];
  const ultimo = esiti.at(-1);
  return { nome, motivo, ultimoEsito: ultimo ? { quando: ultimo[1], esito: ultimo[2] } : null, tentativi: esiti.length };
}
