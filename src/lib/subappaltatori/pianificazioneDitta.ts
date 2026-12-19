import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";

export function totaleVariante(lavori: string, oneri: string) {
  const valori = [lavori, oneri].map(parseDecimalITStrict);
  if (valori.some(n => !Number.isFinite(n) || n < 0 || Math.abs(n*100 - Math.round(n*100)) > 1e-6)) return null;
  return (Math.round(valori[0]*100) + Math.round(valori[1]*100))/100;
}

const iso = (data: Date) => format(data, "yyyy-MM-dd");
export function settimanaDitta(giorno: string, periodi: { dal:string; al?:string|null; operaio_id:string; order_id:string }[]) {
  const lunedi = startOfWeek(parseISO(giorno), {weekStartsOn:1});
  return Array.from({length:7}, (_,i) => {
    const data = iso(addDays(lunedi,i));
    const cantieri = new Map<string, Set<string>>();
    for (const p of periodi) {
      if (p.dal > data || (p.al && p.al < data)) continue;
      const set = cantieri.get(p.operaio_id) ?? new Set<string>();
      set.add(p.order_id);
      cantieri.set(p.operaio_id,set);
    }
    return {data, cantieri, sovrapposti:[...cantieri.values()].filter(s=>s.size>1).length};
  });
}

export const filtriFascicolo = ["Tutti", "Da richiedere", "In attesa", "Da verificare", "Scaduti", "Entro 30 giorni"] as const;
export type FiltroFascicolo = typeof filtriFascicolo[number];
export function controlliDocumento(d:{stato:string;data_scadenza?:string|null}, oggi:string, limite:string): FiltroFascicolo[] {
  const filtri: FiltroFascicolo[] = ["Tutti"];
  if (["superato","non_applicabile"].includes(d.stato)) return filtri;
  if (d.stato==="da_richiedere") filtri.push("Da richiedere");
  if (["richiesto","integrazione"].includes(d.stato)) filtri.push("In attesa");
  if (d.stato==="ricevuto") filtri.push("Da verificare");
  if (d.data_scadenza && d.data_scadenza <= limite) filtri.push(d.data_scadenza < oggi ? "Scaduti" : "Entro 30 giorni");
  return filtri;
}
