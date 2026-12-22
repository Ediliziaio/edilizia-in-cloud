/** Un orario per più persone in una volta (22/12/2026): chi non ce l'ha, che cosa si propone, che cosa si scrive. */
import type { HrProfilo } from "@/types/hr";
import { normalizzaOrario } from "@/lib/personale/orarioLavoro";
import { presenzaDaOrarioPossibile, senzaOrario } from "@/lib/personale/regolePersonale";

export const GIORNI_LAVORO = [["Lun", "Lunedì"], ["Mar", "Martedì"], ["Mer", "Mercoledì"], ["Gio", "Giovedì"], ["Ven", "Venerdì"], ["Sab", "Sabato"], ["Dom", "Domenica"]] as const;
const ORDINE: string[] = GIORNI_LAVORO.map(([g]) => g);

export interface OrarioProposto { giorni: string[]; inizio: string; fine: string; pausa: number }
const STANDARD: OrarioProposto = { giorni: ["Lun", "Mar", "Mer", "Gio", "Ven"], inizio: "08:00", fine: "17:00", pausa: 60 };
const hhmm = (v?: string | null) => (v ?? "").slice(0, 5);
const inOrdine = (giorni: readonly string[]) => [...giorni].sort((a, b) => ORDINE.indexOf(a) - ORDINE.indexOf(b));

/** Chi può avere un orario: i dipendenti attivi, prima quelli che non ce l'hanno. */
export function personePerOrario(profili: readonly HrProfilo[]) {
  const per = (a: HrProfilo, b: HrProfilo) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, "it");
  const dipendenti = profili.filter(presenzaDaOrarioPossibile);
  return { senza: dipendenti.filter(senzaOrario).sort(per), con: dipendenti.filter((p) => !senzaOrario(p)).sort(per) };
}

/** Si parte dall'orario più usato in azienda; se non c'è, 8–17 con un'ora di pausa. */
export function orarioProposto(profili: readonly HrProfilo[]): OrarioProposto {
  const conti = new Map<string, { n: number; o: OrarioProposto }>();
  for (const p of profili) {
    if (!presenzaDaOrarioPossibile(p) || senzaOrario(p) || p.orario_tipo === "part_time" || !p.orario_inizio || !p.orario_fine) continue;
    const o = { giorni: inOrdine(p.giorni_lavorativi ?? []), inizio: hhmm(p.orario_inizio), fine: hhmm(p.orario_fine), pausa: Number(p.pausa_pranzo_minuti ?? 0) };
    const chiave = JSON.stringify(o), c = conti.get(chiave);
    if (c) c.n++; else conti.set(chiave, { n: 1, o });
  }
  return [...conti.values()].sort((a, b) => b.n - a.n)[0]?.o ?? STANDARD;
}

/** Quello che si scrive sulla scheda, oppure perché non si può. Le frasi vanno tradotte. */
export function calcolaOrario(o: OrarioProposto): { dati: Partial<HrProfilo>; ore: number; settimana: number } | { errore: string } {
  if (!o.giorni.length) return { errore: "Scegli almeno un giorno." };
  if (!o.inizio || !o.fine) return { errore: "Scrivi inizio e fine." };
  // Chi lavora di notte ha un orario suo: si scrive nella sua scheda.
  if (o.fine <= o.inizio) return { errore: "La fine deve venire dopo l'inizio." };
  let ore: number | undefined;
  try { ore = normalizzaOrario({ orario_inizio: o.inizio, orario_fine: o.fine, pausa_pranzo_minuti: Number.isFinite(o.pausa) ? o.pausa : 0 }).ore_giornaliere; }
  catch (e) { return { errore: (e as Error).message }; }
  if (!ore || ore <= 0) return { errore: "Con questa pausa non resta nessuna ora di lavoro." };
  const settimana = Math.round(ore * o.giorni.length * 100) / 100;
  ore = Math.round(ore * 100) / 100;
  return {
    ore, settimana,
    dati: {
      giorni_lavorativi: inOrdine(o.giorni), orario_inizio: o.inizio, orario_fine: o.fine, ore_giornaliere: ore, ore_settimanali: settimana,
      // La pausa qui è una durata: un vecchio «dalle alle» darebbe altre ore.
      pausa_pranzo_minuti: Number.isFinite(o.pausa) ? o.pausa : 0, pausa_pranzo_inizio: null, pausa_pranzo_fine: null,
    },
  };
}

/** L'orario di adesso in una riga: «8:00–17:00 · 8 h». */
export const orarioInBreve = (p: HrProfilo) =>
  [p.orario_inizio && p.orario_fine ? `${hhmm(p.orario_inizio)}–${hhmm(p.orario_fine)}` : null, Number(p.ore_giornaliere) > 0 ? `${String(Number(p.ore_giornaliere)).replace(".", ",")} h` : null, inOrdine(p.giorni_lavorativi ?? []).join(" ")].filter(Boolean).join(" · ");
