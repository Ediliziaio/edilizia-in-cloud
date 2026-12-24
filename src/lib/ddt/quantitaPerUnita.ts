import {normalizzaUnitaConfronto} from './unitaConfronto';
export interface RigaQuantitaDDT {quantita?: number | null; unita_misura?: string | null}
/** `unita` è l'alias con cui si confronta («ml»); `scritta` è come la scrivono le righe («m»), se lo fanno tutte allo stesso modo. */
export interface QuantitaUnitaDDT {unita:string; scritta:string; quantita:number; righe:number; daVerificare:number}
/** Nessuna conversione: le sole grafie equivalenti condividono il riepilogo. */
export function quantitaPerUnita(righe: ReadonlyArray<RigaQuantitaDDT>): QuantitaUnitaDDT[] {
 const gruppi=new Map<string,QuantitaUnitaDDT>();
 for(const r of righe){
  const unita=normalizzaUnitaConfronto(r.unita_misura),scritta=(r.unita_misura??'').trim();
  const g=gruppi.get(unita)??{unita,scritta,quantita:0,righe:0,daVerificare:0};
  if(g.scritta!==scritta)g.scritta=unita;
  g.righe++;
  if(typeof r.quantita==='number'&&Number.isFinite(r.quantita)&&r.quantita>=0)g.quantita+=r.quantita;else g.daVerificare++;
  gruppi.set(unita,g);
 }
 return [...gruppi.values()].map(g=>({...g,quantita:Number(g.quantita.toPrecision(15))}));
}
/** Un totale unico esiste soltanto con una UM nota, quantità valide e finite. */
export function quantitaOmogenea(righe: ReadonlyArray<RigaQuantitaDDT>):number|null{
 if(!righe.length)return 0;
 const gruppi=quantitaPerUnita(righe),g=gruppi[0];
 return gruppi.length===1&&!!g.unita&&!g.daVerificare&&Number.isFinite(g.quantita)?g.quantita:null;
}
/** Colonna legacy NOT NULL: 0 è un segnaposto interno, mai un totale di unità miste. */
export function quantitaRicevutaLegacy(righe: ReadonlyArray<RigaQuantitaDDT>,manuale=0):number{
 return righe.length?quantitaOmogenea(righe)??0:Number.isFinite(manuale)&&manuale>=0?manuale:0;
}
export function formattaQuantitaPerUnita(righe:ReadonlyArray<RigaQuantitaDDT>,locale='it-IT',t:(testo:string)=>string=testo=>testo):string{
 return quantitaPerUnita(righe).map(g=>{
  const unita=g.scritta||t('UM da verificare');
  const q=g.daVerificare===g.righe||!Number.isFinite(g.quantita)?'—':g.quantita.toLocaleString(locale,{maximumFractionDigits:6,useGrouping:true});
  return `${q} ${unita}${g.daVerificare?' · '+t('quantità da verificare'):''}`;
 }).join(' · ');
}
