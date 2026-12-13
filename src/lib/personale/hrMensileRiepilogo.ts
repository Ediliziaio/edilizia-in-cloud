import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { anomalieCella, type RigaMensile } from "./hrMensile";

/** Fonti distinte: le ore HR non si sommano ai rapportini dello stesso lavoro. */
export function riepilogoMensile(righe: RigaMensile[], oggi: string) {
  let ore = 0, giornate = 0, verifiche = 0, incompleto = false;
  for (const riga of righe) for (const cella of riga.celle.values()) {
    if (anomalieCella(cella, oggi).length) verifiche++;
    if (!cella.giornata) continue;
    giornate++;
    const valore = cella.giornata.ore_lavorate;
    if (valore == null || !Number.isFinite(Number(valore)) || Number(valore) < 0) incompleto = true;
    else ore += Number(valore);
  }
  return { persone: righe.length, giornate, verifiche, oreHr: incompleto || !giornate ? null : ore };
}

export function riepilogoOreCantiere(righe: DailyHoursLine[], nonAttribuite: DailyHoursUnassigned[]) {
  const tutte = [...righe, ...nonAttribuite];
  const somma = (pending: boolean) => tutte.filter(r => r.pending === pending).reduce((totale, r) => totale + r.hours, 0);
  return { approvate: somma(false), inAttesa: somma(true) };
}
