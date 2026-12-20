/**
 * Regole dei brand dell'outreach, senza React: finestra di invio, controllo dei
 * valori prima di salvare, e cosa dire di firma e pool. Il motore che le applica
 * è `outreach-dispatch`: la firma della casella vince su quella del brand, il
 * footer va in fondo a ogni email (anche in stile umano), la frase d'uscita la
 * aggiunge il motore solo se il corpo non ne ha già una.
 */

/**
 * Finestra di invio del brand. 0=Dom … 6=Sab. Senza una sua il brand spedisce lun–ven 8–19.
 * `endHourByDay` anticipa la chiusura di un giorno (chiavi "0"-"6"): { "6": 13 } = il sabato solo la mattina.
 */
export interface Finestra { days: number[]; startHour: number; endHour: number; timeZone: string; endHourByDay?: Record<string, number> }

export const FINESTRA_PREDEFINITA: Finestra = { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 19, timeZone: "Europe/Rome" };
export const GIORNI: Array<[number, string]> = [[1, "Lun"], [2, "Mar"], [3, "Mer"], [4, "Gio"], [5, "Ven"], [6, "Sab"], [0, "Dom"]];
/** Stessa frase di `_shared/outreach-uscita.ts`: è quella che il motore usa se il brand non ne scrive una. */
export const FRASE_USCITA_DEFAULT = "Se non ti interessa, rispondi «no» e non ti scrivo più.";

/** Il sabato chiude prima? L'ora, se è dentro la giornata; sennò null (sabato intero). */
export function chiusuraSabato(f: Finestra): number | null {
  const h = f.endHourByDay?.["6"];
  return typeof h === "number" && h > f.startHour && h < f.endHour ? h : null;
}

/** «Lun–Sab · 7-20, sab 7-13»: giorni consecutivi compressi, per stare in una cella. */
export function descriviFinestra(f: Finestra | null | undefined): string {
  if (!f) return "Lun–Ven · 8-19 · standard";
  const ordine = GIORNI.filter(([n]) => f.days.includes(n));
  let giorni: string;
  if (ordine.length === 0) giorni = "nessun giorno";
  else {
    // Consecutivi nell'ordine lun→dom: «Lun–Sab» invece di «Lun Mar Mer Gio Ven Sab».
    const indici = ordine.map(([n]) => GIORNI.findIndex(([g]) => g === n));
    const consecutivi = indici.every((x, i) => i === 0 || x === indici[i - 1] + 1);
    giorni = consecutivi && ordine.length >= 3
      ? `${ordine[0][1]}–${ordine[ordine.length - 1][1]}`
      : ordine.map(([, l]) => l).join(" ");
  }
  const sab = f.days.includes(6) ? chiusuraSabato(f) : null;
  return `${giorni} · ${f.startHour}-${f.endHour}${sab ? `, sab ${f.startHour}-${sab}` : ""}`;
}

export interface ValoriBrand {
  name: string;
  fromName: string;
  replyTo: string;
  signature: string;
  footerAddress: string;
  trackingBase: string;
  nuoviAlGiorno: string;
  stileUmano: boolean;
  fraseAutomatica: boolean;
  frase: string;
  finestra: Finestra | null;
}

export interface PatchBrand {
  name: string;
  from_name: string | null;
  reply_to: string | null;
  signature: string | null;
  footer_address: string | null;
  tracking_base_url: string | null;
  new_per_day: number | null;
  stile_umano: boolean;
  frase_uscita_automatica: boolean;
  frase_uscita: string | null;
  send_window: Finestra | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HTTPS = /^https:\/\/[^\s/]+(\/\S*)?$/;

/** Controlla i valori del modulo e li traduce nelle colonne. Un errore alla volta, il primo. */
export function validaBrand(v: ValoriBrand, nomiAltri: string[] = []): { ok: true; patch: PatchBrand } | { ok: false; errore: string } {
  const name = v.name.trim();
  if (!name) return { ok: false, errore: "Il brand ha bisogno di un nome" };
  // Due brand con lo stesso nome non si distinguono nella scelta della sequenza.
  if (nomiAltri.some((n) => n.trim().toLowerCase() === name.toLowerCase())) return { ok: false, errore: `C'è già un brand «${name}»` };
  const replyTo = v.replyTo.trim();
  if (replyTo && !EMAIL.test(replyTo)) return { ok: false, errore: "Il reply-to deve essere un indirizzo email" };
  const base = v.trackingBase.trim().replace(/\/+$/, "");
  if (base && !HTTPS.test(base)) return { ok: false, errore: "La base dei link deve essere un indirizzo https:// (es. https://link.tuodominio.it/l)" };
  let nuovi: number | null = null;
  if (v.nuoviAlGiorno.trim()) {
    nuovi = Number(v.nuoviAlGiorno.trim());
    if (!Number.isInteger(nuovi) || nuovi < 0) return { ok: false, errore: "«Nuovi al giorno» deve essere un numero intero, 0 o più" };
  }
  const f = v.finestra;
  if (f) {
    if (f.days.length === 0) return { ok: false, errore: "Scegli almeno un giorno di invio, o togli gli orari propri" };
    const ore = [f.startHour, f.endHour];
    if (ore.some((h) => !Number.isInteger(h)) || f.startHour < 0 || f.endHour > 24 || f.startHour >= f.endHour) {
      return { ok: false, errore: "Gli orari vanno da 0 a 24, e l'inizio deve venire prima della fine" };
    }
  }
  const frase = v.frase.trim();
  return {
    ok: true,
    patch: {
      name,
      from_name: v.fromName.trim() || null,
      reply_to: replyTo || null,
      signature: v.signature.trim() || null,
      footer_address: v.footerAddress.trim() || null,
      tracking_base_url: base || null,
      new_per_day: nuovi,
      stile_umano: v.stileUmano,
      // Fuori dallo stile umano la frase non la mette nessuno: si salva com'era scelta.
      frase_uscita_automatica: v.fraseAutomatica,
      // Uguale alla predefinita = nessuna frase propria: se la predefinita cambia, segue.
      frase_uscita: frase && frase !== FRASE_USCITA_DEFAULT ? frase : null,
      send_window: f ? { ...f, timeZone: f.timeZone || "Europe/Rome" } : null,
    },
  };
}

/** Valori del modulo a partire da un brand salvato (o vuoti, per crearne uno). */
export function valoriDaBrand(b?: {
  name?: string | null; from_name?: string | null; reply_to?: string | null; signature?: string | null;
  footer_address?: string | null; tracking_base_url?: string | null; new_per_day?: number | null;
  stile_umano?: boolean | null; frase_uscita_automatica?: boolean | null; frase_uscita?: string | null;
  send_window?: Finestra | null;
}): ValoriBrand {
  return {
    name: b?.name ?? "",
    fromName: b?.from_name ?? "",
    replyTo: b?.reply_to ?? "",
    signature: b?.signature ?? "",
    footerAddress: b?.footer_address ?? "",
    trackingBase: b?.tracking_base_url ?? "",
    nuoviAlGiorno: b?.new_per_day != null ? String(b.new_per_day) : "",
    stileUmano: b?.stile_umano !== false,
    fraseAutomatica: b?.frase_uscita_automatica !== false,
    frase: b?.frase_uscita ?? "",
    finestra: b?.send_window ?? null,
  };
}

/** Quale firma esce davvero: quella della casella, se c'è, altrimenti quella del brand. */
export function riassuntoFirma(firmaBrand: string | null | undefined, caselle: number, caselleConFirma: number):
  { testo: string; tono: "ok" | "attenzione" | "neutro" } {
  if (caselle === 0) return firmaBrand ? { testo: "del brand", tono: "ok" } : { testo: "nessuna", tono: "neutro" };
  const senza = caselle - caselleConFirma;
  if (senza === 0) return { testo: "di ogni casella", tono: "ok" };
  if (firmaBrand) return { testo: caselleConFirma > 0 ? `casella, sennò brand` : "del brand", tono: "ok" };
  return { testo: `${senza} ${senza === 1 ? "casella" : "caselle"} senza firma`, tono: "attenzione" };
}

/** Un brand si può eliminare solo se nessuna sequenza attiva spedisce col suo pool. */
export function motivoNonEliminabile(sequenzeAttive: number): string | null {
  if (sequenzeAttive === 0) return null;
  return `${sequenzeAttive} ${sequenzeAttive === 1 ? "sequenza attiva spedisce" : "sequenze attive spediscono"} da questo brand: mettile in pausa prima`;
}

/**
 * Il brand dovrebbe spedire ma non lo fa: è attivo, ha sequenze attive e l'ultima
 * email di outreach dalle sue caselle è di più di `giorni` giorni fa (o mai).
 * Al 17/12/2026 Edilizia in Cloud e Marketing Edile non spedivano dal 07/10 e
 * ThermoDMR dal 21/11, con la riga del brand che diceva solo «attivo».
 */
export function brandFermo(
  b: { status: string }, sequenzeAttive: number, ultimoInvio: string | null, adesso: Date = new Date(), giorni = 7,
): boolean {
  if (b.status !== "active" || sequenzeAttive === 0) return false;
  if (!ultimoInvio) return true;
  return adesso.getTime() - new Date(ultimoInvio).getTime() > giorni * 86_400_000;
}
