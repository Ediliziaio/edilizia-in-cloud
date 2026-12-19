import { variationDecimal, type VariationDraft } from "./variationDraft";
import type { RigaRichiesta } from "../subappaltatori/richiesteDaLavorazioni";

export function vociPerDitta(d: VariationDraft): RigaRichiesta[] {
  if (d.kind === "riduzione" || !d.title.trim()) return [];
  const voci = d.pricing === "voci" ? d.lines : [{
    description: d.description.trim() || d.title, quantity: "1", unit: "a corpo",
  }];
  if (!voci.length || voci.length > 500) return [];
  const righe: RigaRichiesta[] = [];
  for (const v of voci) {
    const quantita = variationDecimal(v.quantity);
    if (!v.description.trim() || !quantita || quantita < 0) return [];
    righe.push({ id: String(righe.length+1), ambito:"altri-lavori", fase:d.title.trim(),
      descrizione:d.pricing==="voci" ? v.description.trim()+" · "+quantita.toLocaleString("it-IT")+" "+(v.unit?.trim()||"cad") : v.description.trim(),
      unita:"a corpo", quantita:1, comprende:"fornitura_e_posa" });
  }
  return righe;
}

export function costoExtra(lines: VariationDraft["lines"]) {
  let cent = 0;
  if (!lines.length) return null;
  for (const line of lines) {
    const q = variationDecimal(line.quantity), p = variationDecimal(line.cost ?? "");
    if (q == null || q <= 0 || p == null || p < 0) return null;
    cent += Math.round(q*p*100);
  }
  return cent/100;
}

export function slittamentoExtra(fine:string, giorni:number, settimana:number[], chiusure:ReadonlySet<string>) {
  if (!Number.isInteger(giorni) || giorni < 1 || giorni > 3650 || !settimana.some(n=>Number.isInteger(n)&&n>=0&&n<=6)) return null;
  const data = new Date(fine+"T12:00:00Z");
  if (!Number.isFinite(data.getTime()) || data.toISOString().slice(0,10)!==fine) return null;
  for(let i=0;i<giorni*14+366;i++){
    data.setUTCDate(data.getUTCDate()+1);
    const iso=data.toISOString().slice(0,10);
    if(settimana.includes(data.getUTCDay())&&!chiusure.has(iso)&& --giorni===0)return iso;
  }
  return null;
}
