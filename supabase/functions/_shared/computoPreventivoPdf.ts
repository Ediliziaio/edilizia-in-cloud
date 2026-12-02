import type { PdfPaginaPosizionata, PdfPezzoTesto } from './computoPrimusPdf.ts';
import type { ComputoStrutturato, ComputoVoceStrutturata } from './computoStrutturato.ts';
const clean=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.\s]/g,'');
const number=(s:string)=>{const t=s.replace(/[€\s]/g,'');return /^[+-]?\d[\d.,]*$/.test(t)?Number(t.includes(',')?t.replace(/\./g,'').replace(',','.'):t):NaN;};
const netSummary=(text:string)=>/^(imponibile|totale senza iva|totale netto):?$/i.test(text.trim());
const center=(p:PdfPezzoTesto)=>(p.x+(p.right??p.x))/2;
const unit=(s:string)=>({'metriquadrati':'mq','metricubi':'mc','metrilineari':'ml','cadauno':'cad','acorpo':'corpo'}[clean(s)]??s.trim());
const isUnit=(s:string)=>/^(mq|mc|ml|m2|m3|m²|m³|cad|cadauno|corpo|acorpo|ore|ora|h|pz|kg|m|metriquadrati|metricubi|metrilineari)$/.test(clean(s));
/** Compact quotations may have no row numbers or the words "computo metrico".
 * Accept only explicit, complete columns AND an independently printed net total.
 * An incomplete/ambiguous row sends the entire document to the AI review path. */
export function leggiPreventivoPdf(pages:PdfPaginaPosizionata[]):ComputoStrutturato|null {
 const rows:ComputoVoceStrutturata[]=[];let total:number|null=null;
 for(const page of pages){
  const q=page.items.find(i=>/^(qta|quantita)$/.test(clean(i.text)));
  if(!q)continue;
  const p=page.items.find(i=>i.x>q.x&&Math.abs(i.y-q.y)<3&&/^prezzo(?:unitario|unit)?$/.test(clean(i.text)));
  const t=p&&page.items.find(i=>i.x>p.x&&Math.abs(i.y-q.y)<3&&/^(totale|importo)$/.test(clean(i.text)));
  const u=page.items.find(i=>i.x<q.x&&Math.abs(i.y-q.y)<3&&clean(i.text)==='um');
  const d=page.items.find(i=>u&&i.x<u.x&&Math.abs(i.y-q.y)<3&&/descrizione/i.test(i.text));
  if(!p||!t||!u||!d)continue;
  const boundaries=[(center(u)+center(q))/2,(center(q)+center(p))/2,(center(p)+center(t))/2];
  const below=page.items.filter(i=>i.y<q.y-3);
  const units=below.filter(i=>center(i)>=u.x-12&&center(i)<boundaries[0]&&isUnit(i.text)).sort((a,b)=>b.y-a.y);
  const numbered=units.every(a=>below.some(i=>i.x<d.x+30&&Math.abs(i.y-a.y)<3&&/^\d+(?:\.\d+)?$/.test(i.text.trim())));
  for(let n=0;n<units.length;n++){
   const anchor=units[n];const numbers=below.filter(i=>Math.abs(i.y-anchor.y)<3&&Number.isFinite(number(i.text)));
   const cells=[numbers.filter(i=>center(i)>=boundaries[0]&&center(i)<boundaries[1]),numbers.filter(i=>center(i)>=boundaries[1]&&center(i)<boundaries[2]),numbers.filter(i=>center(i)>=boundaries[2])];
   if(cells.some(c=>c.length!==1))return null;
   const [quantity,price,amount]=cells.map(c=>number(c[0].text));
   if(quantity<0||price<0||Math.abs(Math.round(quantity*price*100)/100-amount)>.01)return null;
   // Numbered documents delimit rows at their ordinal, while compact quotes
   // center the numeric cells between wrapped description lines.
   const top = numbered ? anchor.y + 3 : n ? (units[n-1].y + anchor.y)/2 : q.y - 3;
   let bottom: number;
   if (numbered) {
     const summaryY = Math.max(...below.filter(i => i.y < anchor.y && netSummary(i.text)).map(i => i.y), anchor.y - 60);
     bottom = (units[n+1]?.y ?? summaryY) + 3;
   } else bottom = n < units.length - 1 ? (units[n+1].y + anchor.y)/2 : anchor.y - 18;
   const description=below.filter(i=>i.x>=d.x-2&&i.x<u.x-8&&!isUnit(i.text)&&i.y<top&&i.y>bottom).sort((a,b)=>Math.abs(a.y-b.y)>2?b.y-a.y:a.x-b.x).map(i=>i.text.trim()).join(' ').replace(/^\d+(?:\.\d+)?\s+/,'').trim();
   if(!description||/^(totale|iva|imponibile)/i.test(description))return null;
   rows.push({numero_ordine:String(rows.length+1),codici:[],codice_tariffa:'',descrizione:description,descrizione_troncata:false,unita_misura:unit(anchor.text),quantita:quantity,prezzo_unitario:price,importo:amount,sezione:null,is_sicurezza:false,is_detrazione:false,a_corpo:/corpo/i.test(anchor.text),super_categoria:null,categoria:null,sotto_categoria:null,misure:[],pagina:page.page,avvisi:[]});
  }
  for(const label of below.filter(i=>netSummary(i.text))){const values=below.filter(i=>i.x>label.x&&Math.abs(i.y-label.y)<3&&Number.isFinite(number(i.text)));if(values.length===1){const next=number(values[0].text);if(total!==null&&total!==next)return null;total=next;}}
 }
 if(!rows.length||total===null||Math.abs(Math.round(rows.reduce((s,r)=>s+(r.importo??0),0)*100)/100-total)>.01)return null;
 return {formato:'tabellare_pdf',metadata:{},voci:rows,totale_dichiarato:total,riepiloghi:[],prezzari:[],avvisi:['Tabella letta sul dispositivo senza AI; quantità, prezzi e somma confrontati con l’imponibile stampato.']};
}
