import type { RicevutaDaIntegrare } from "./integrazioneRicevuta";

export function pilotaEstere(id?: string | null) {
  return !!id && id === import.meta.env.VITE_ESTERE_PILOTA &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(import.meta.env.VITE_SUPABASE_URL ?? "");
}

export const operazioni = {
  servizi: "Servizi generici imponibili in Italia",
  spediti: "Beni spediti da un altro Stato UE in Italia, senza posa",
  italia: "Beni già in Italia, art. 17 comma 2",
  dogana: "Importazione con bolletta doganale",
  dubbio: "Altri casi o dubbi · verifica con il commercialista",
};
export type Scelta = { basi?:Record<string,string>; operazione?: keyof typeof operazioni; aliquota?: string; ricezione?: string; effettuazione?: string; data?: string; ordinaria?: boolean };
export type Originale = RicevutaDaIntegrare & { note_interne?:string|null; company_cost_id?:string|null; updated_at: string; totale_documento: number; iva_totale: number; detraibilita_percentuale?: number | null };
export const ue = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));
export function proposta(f: Originale, s: Scelta) {
  const paese = f.cedente_paese?.trim().toUpperCase() ?? "";
  const revisione = (motivo: string) => ({ motivo, td: "", termine: "" });
  if (!/^[A-Z]{2}$/.test(paese) || ["IT","XX","ZZ","SM","VA","XI"].includes(paese) || !f.cedente_piva?.trim() || !f.numero_fattura.trim() || !f.cedente_ragione_sociale.trim())
    return revisione("Verifica Paese e identificativi sull’originale");
  if (f.tipo_documento !== "TD01" || !(Number(f.imponibile_totale)>0) || f.iva_totale !== 0 ||
    f.imponibile_totale !== f.totale_documento || (f.detraibilita_percentuale ?? 100)!==100 ||
    (f.riepilogo_iva != null && (!Array.isArray(f.riepilogo_iva) || f.riepilogo_iva.length>1)))
    return revisione("Verifica tipo, importi, IVA e detraibilità");
  if (s.operazione === "dogana") return revisione("Bolletta doganale · verifica la registrazione separata");
  if (!s.operazione || !["servizi","spediti","italia"].includes(s.operazione)) return revisione("Chiarisci l’operazione");
  if (s.operazione==="spediti" && !ue.has(paese)) return revisione("Verifica il percorso e lo stabilimento del fornitore");
  if(s.aliquota==="multi"&&ripartoIva(Number(f.imponibile_totale),s)===null)return revisione("Ripartisci tutto l’imponibile tra almeno due aliquote");
  if (!s.ordinaria || !["multi","4","5","10","22"].includes(s.aliquota ?? "")) return revisione("Conferma i requisiti e l’aliquota italiana");
  const riferimento = ue.has(paese) ? s.ricezione : s.effettuazione;
  if (!s.ricezione || !riferimento || !s.data || s.ricezione < f.data_fattura || s.data < riferimento ||
    (!ue.has(paese) && riferimento > s.ricezione) ||
    [s.ricezione,riferimento,s.data].some(x=>!/^\d{4}-\d\d-\d\d$/.test(x) || !Number.isFinite(Date.parse(x)) || new Date(x).toISOString().slice(0,10)!==x))
    return revisione("Controlla ricezione, effettuazione e data della bozza");
  const termine = new Date(riferimento);
  termine.setUTCMonth(termine.getUTCMonth()+1,15);
  return { td: s.operazione==="servizi" ? "TD17" : s.operazione==="spediti" ? "TD18" : "TD19",
    termine: termine.toISOString().slice(0,10), motivo: ue.has(paese) ? "Ricezione" : "Effettuazione" };
}

export function ripartoIva(totale:number,s:Scelta){
 const basi=s.basi??{};
 const righe=Object.entries(basi).filter(([,v])=>v!=="");
 if(righe.length<2)return null;
 let cent=0,iva=0;
 for(const [a,v] of righe){
   if(!["4","5","10","22"].includes(a)||!/^\d{1,10}([,.]\d{1,2})?$/.test(v))return null;
   const n=Math.round(Number(v.replace(",","."))*100);
   if(!n)return null;
   cent+=n;
   iva+=Math.floor((n*Number(a)+50)/100);
 }
 return cent===Math.round(totale*100)?iva/100:null;
}
