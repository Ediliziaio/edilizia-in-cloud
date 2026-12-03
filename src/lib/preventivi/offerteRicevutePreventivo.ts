import {supabase} from '@/integrations/supabase/client';
import {withAbortableClientTimeout} from '@/lib/query-timeout';
type Row=Record<string,unknown>;
async function pagine(table:string,select:string,company:string,signal:AbortSignal,field?:string,value?:string|readonly string[]):Promise<Row[]>{
 const result:Row[]=[];
 for(let from=0;;from+=500){
  const {data,error}=await withAbortableClientTimeout(s=>{
   let q=supabase.from(table as never).select(select).eq('company_id',company);
   if(field&&typeof value==='string')q=q.eq(field,value);else if(field&&Array.isArray(value))q=q.in(field,value);
   return q.order('id').range(from,from+499).abortSignal(s);
  },'Offerte ricevute',12_000,signal);
  if(error)throw new Error('Offerte ricevute non disponibili. Verifica i permessi e riprova.');
  if(!Array.isArray(data))throw new Error('Risposta delle offerte non valida.');
  result.push(...data as unknown as Row[]);
  if(result.length>20000)throw new Error('Troppe righe di offerta. Apri una richiesta più specifica.');
  if(data.length<500)return result;
 }
}
export type OffertaPerPreventivo={id:string;rfqId:string;fornitoreId:string;fornitore:string;descrizione:string;unita:string;netto:number};
export async function caricaOfferteRicevute(company:string,rfqId:string,signal:AbortSignal):Promise<OffertaPerPreventivo[]>{
 const [items,suppliers]=await Promise.all([
  pagine('supplier_rfq_items','id,rfq_id,descrizione,unita_misura',company,signal,'rfq_id',rfqId),
  pagine('supplier_rfq_suppliers','id,rfq_id,supplier_id,status,validita_offerta,aggancio_da_confermare,suppliers(name)',company,signal,'rfq_id',rfqId),
 ]);
 const oggi=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Rome'});
 const invitations=suppliers.filter(s=>s.rfq_id===rfqId&&s.status==='risposta'&&s.aggancio_da_confermare!==true&&(!s.validita_offerta||String(s.validita_offerta)>=oggi));
 const quotes:Row[]=[];
 for(let i=0;i<invitations.length;i+=100)quotes.push(...await pagine('supplier_rfq_quotes','id,rfq_supplier_id,rfq_item_id,prezzo_unitario,sconto_percentuale,disponibile',company,signal,'rfq_supplier_id',invitations.slice(i,i+100).map(s=>String(s.id))));
 const byItem=new Map(items.filter(i=>i.rfq_id===rfqId).map(i=>[i.id,i])),bySupplier=new Map(invitations.map(s=>[s.id,s]));
 return quotes.flatMap(q=>{
  const item=byItem.get(q.rfq_item_id),supplier=bySupplier.get(q.rfq_supplier_id);
  if(!item||!supplier||q.disponibile!==true||typeof q.prezzo_unitario!=='number'||!Number.isFinite(q.prezzo_unitario)||q.prezzo_unitario<0)return[];
  const sconto=Number(q.sconto_percentuale??0);if(!Number.isFinite(sconto)||sconto<0||sconto>100)return[];
  const name=supplier.suppliers&&typeof supplier.suppliers==='object'?(supplier.suppliers as Row).name:null;
  return[{id:String(q.id),rfqId,fornitoreId:String(supplier.supplier_id),fornitore:String(name??'Fornitore'),descrizione:String(item.descrizione??''),unita:String(item.unita_misura??''),netto:Math.round((q.prezzo_unitario*(1-sconto/100)+Number.EPSILON)*10000)/10000}];
 });
}

export function caricaRichiesteOfferta(company:string,signal:AbortSignal){
 return pagine('supplier_rfqs','id,titolo,rfq_number',company,signal);
}
