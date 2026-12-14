import type { Campo } from "@/lib/custom-fields/anagrafica";
export const richiamo = (testo: string) => testo.startsWith("Richiamare (tel)");
export function oraRoma(tempo: number) {
  const parti = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(tempo));
  return parti.replace(",", "").split(" ");
}
export function regolaCampo(c: Campo) {
  const meta = c.anagrafica as {
    pipeline?: string;
    modello?: string;
    dipendeDa?: string;
    obbligatorioIn?: string;
    valoreCondizione?: string;
    ordinePopup?: number;
    nascostoPopup?: boolean;
  } | null;
  return {
    ordinePopup: meta?.ordinePopup,
    nascostoPopup: meta?.nascostoPopup,
    valoreCondizione: meta?.valoreCondizione,
    pipeline: meta?.pipeline,
    modello: meta?.modello,
    dipendeDa: meta?.dipendeDa,
    obbligatorioIn: meta?.obbligatorioIn,
  };
}
export function visibili<T extends Campo>(
  campi: T[],
  valori: Record<string, string>,
  fase: string,
) {
  function mostra(c:T, visitati = new Set<string>()):boolean {
    if(c.is_required) return true;
    const regola=regolaCampo(c);
    if(regola.nascostoPopup || visitati.has(c.id))return false;
    if(!regola.dipendeDa)return true;
    visitati.add(c.id);
    const padre=campi.find(x=>x.name===regola.dipendeDa);
    return !!padre && valori[padre.id]===(regola.valoreCondizione || "Sì") && mostra(padre,visitati);
  }
  const ordine=(c:T)=>regolaCampo(c).ordinePopup ?? (c as Campo & {position?:number}).position ?? 999;
  return campi.filter(c=>mostra(c)).sort((a,b)=>ordine(a)-ordine(b))
    .map(c=>({...c,is_required:!!c.is_required || (!!fase && regolaCampo(c).obbligatorioIn===fase)}));
}
