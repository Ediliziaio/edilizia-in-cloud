/**
 * Consumi e rifornimenti da guardare, dal file della carta carburante (22/12/2026).
 *
 * Il consumo è una media su più pieni: litri messi dopo la prima lettura dei chilometri, divisi per i chilometri fatti.
 * Un singolo pieno non dice niente, perché può essere parziale. Le segnalazioni sono «da guardare», mai un'accusa: si
 * accendono solo con abbastanza rifornimenti per fare un confronto.
 */
import type { Pedaggio } from "@/lib/mezzi/pedaggi";

export type Segnale = "chilometri" | "due_volte" | "consumo_alto" | "prezzo";
export interface ConsumoMezzo { mezzo_id: string; litri: number; km: number; media: number | null; segnali: { id: string; giorno: string; segnale: Segnale }[] }

const MIN_KM = 200, MAX_KM_GIORNO = 1200;
const mediana = (v: number[]) => { const o = [...v].sort((a, b) => a - b), m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
const giorni = (a: string, b: string) => Math.max(1, (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1);

/** Lavaggi e AdBlue stanno nello stesso file ma non fanno andare il furgone. */
const eCarburante = (p: Pedaggio) => (p.litri ?? 0) > 0 && p.importo > 0 && !/ad ?blue|urea/i.test(p.descrizione ?? "");

/** `da` limita litri, km e segnali a un periodo; i giorni prima servono solo per il confronto. */
export function consumi(movimenti: Pedaggio[], da = ""): ConsumoMezzo[] {
  const buoni = movimenti.filter((p) => p.mezzo_id && eCarburante(p));
  const prezzi = movimenti.filter(eCarburante).map((p) => p.importo / p.litri!);
  const prezzoTipico = prezzi.length >= 5 ? mediana(prezzi) : null;
  const perMezzo = new Map<string, Pedaggio[]>();
  for (const p of buoni) perMezzo.set(p.mezzo_id!, [...(perMezzo.get(p.mezzo_id!) ?? []), p]);

  return [...perMezzo].map(([mezzo_id, ps]) => {
    ps.sort((a, b) => a.giorno.localeCompare(b.giorno) || (a.ora ?? "").localeCompare(b.ora ?? "") || (a.km ?? 0) - (b.km ?? 0));
    const segnali: ConsumoMezzo["segnali"] = [];
    const segna = (p: Pedaggio, segnale: Segnale) => { if (p.giorno >= da) segnali.push({ id: p.id, giorno: p.giorno, segnale }); };
    const tratti: { p: Pedaggio; km: number; litri: number }[] = [];
    let ultima: Pedaggio | null = null, litri = 0;
    ps.forEach((p, i) => {
      if (i && ps[i - 1].giorno === p.giorno) segna(p, "due_volte");
      if (prezzoTipico && Math.abs(p.importo / p.litri! - prezzoTipico) > prezzoTipico * 0.25) segna(p, "prezzo");
      litri += p.litri!;
      if (!p.km) return;
      if (!ultima) { ultima = p; litri = 0; return; }
      const km = p.km - ultima.km!;
      // Lettura sbagliata: si segnala e si salta, i suoi litri vanno nel tratto dopo.
      if (km < 0 || km > MAX_KM_GIORNO * giorni(ultima.giorno, p.giorno)) { segna(p, "chilometri"); return; }
      if (km === 0) return;
      tratti.push({ p, km, litri }); ultima = p; litri = 0;
    });
    for (const x of tratti) {
      const altri = tratti.filter((y) => y !== x), km = altri.reduce((s, y) => s + y.km, 0);
      if (altri.length < 3 || x.km < 100 || km < MIN_KM) continue;
      if (x.litri / x.km > 1.6 * (altri.reduce((s, y) => s + y.litri, 0) / km)) segna(x.p, "consumo_alto");
    }
    segnali.sort((a, b) => a.giorno.localeCompare(b.giorno));
    const nel = tratti.filter((x) => x.p.giorno >= da), km = nel.reduce((s, x) => s + x.km, 0);
    return {
      mezzo_id, km, segnali,
      litri: Math.round(ps.filter((p) => p.giorno >= da).reduce((s, p) => s + p.litri!, 0) * 100) / 100,
      media: km >= MIN_KM ? Math.round((nel.reduce((s, x) => s + x.litri, 0) / km) * 1000) / 10 : null,
    };
  }).filter((c) => c.litri > 0).sort((a, b) => b.segnali.length - a.segnali.length || b.litri - a.litri);
}

/** Quanto è costato un furgone, mese per mese: `mesi` dal più vecchio al più nuovo, sempre tutti. */
export function costoPerMese(movimenti: Pedaggio[], mezzoId: string, mesi: string[]): number[] {
  return mesi.map((m) => Math.round(movimenti.reduce((s, p) => (p.mezzo_id === mezzoId && p.giorno.startsWith(m) ? s + p.importo : s), 0) * 100) / 100);
}

const mesePrima = (mese: string, n: number) => { const d = new Date(`${mese}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); };
/** Gli ultimi tre mesi, compreso quello in corso: il massimo che il database legge in una volta. */
export const ultimiTreMesi = (oggi: string) => [2, 1, 0].map((n) => mesePrima(oggi.slice(0, 7), n));

/** Il mese chiuso di cui manca il file. Solo per chi li carica già, e dal 10: prima il fornitore può non averlo pronto. */
export function meseSenzaFile(movimenti: { giorno: string }[], oggi: string): string | null {
  if (Number(oggi.slice(8, 10)) < 10) return null;
  const chiuso = mesePrima(oggi.slice(0, 7), 1);
  if (movimenti.some((p) => p.giorno.startsWith(chiuso))) return null;
  return movimenti.some((p) => p.giorno < chiuso) ? chiuso : null;
}
