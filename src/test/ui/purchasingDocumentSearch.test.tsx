import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileDocumentSearch, prepareDocumentSearchFields } from '@/lib/search/documentTextSearch';
import { purchaseOrderSearchFields, rfqSearchFields } from '@/lib/acquisti/documentSearchFields';
import { readPurchasingSearchRows, buildPurchasingSearchContents, usePurchaseOrderSearchContents, useSupplierRfqSearchContents } from '@/hooks/usePurchasingSearchContents';
import { costruisciPipeline, filtraOda, FILTRI_VUOTI, type MaterialeAcquisti } from '@/lib/acquisti/pipelineAcquisti';
import type { PurchaseOrder } from '@/hooks/usePurchaseOrders';
import type { SupplierRfq } from '@/hooks/useSupplierRfqs';

type Request={table:string;columns:string;company:string;parents:readonly string[];from:number;to:number;signal:AbortSignal};
const state=vi.hoisted(()=>({company:'demo-2',allowed:true,costs:true,loading:false,permissionError:false,calls:[] as Request[],read:null as null|((request:Request)=>Promise<{data:unknown[]|null;error:unknown}>|{data:unknown[]|null;error:unknown})}));
vi.mock('@/contexts/AuthContext',()=>({useAuth:()=>({effectiveCompany:{id:state.company},user:{id:'user-1'},role:'company_admin',userRoles:['company_admin']})}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({isLoading:state.loading,loadError:state.permissionError,isAdmin:false,canViewOrders:state.allowed,canManagePurchasing:false,canViewCosts:state.costs,solaLettura:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:(table:string)=>{
  const request:Partial<Request>={table};
  const chain={select:(columns:string)=>{request.columns=columns;return chain;},eq:(_field:string,value:string)=>{request.company=value;return chain;},in:(_field:string,parents:string[])=>{request.parents=parents;return chain;},order:()=>chain,range:(from:number,to:number)=>{request.from=from;request.to=to;return chain;},abortSignal:(signal:AbortSignal)=>{request.signal=signal;state.calls.push(request as Request);return Promise.resolve(state.read?.(request as Request)??{data:[],error:null});}};
  return chain;
}}}));
const oda={id:'oda-1',company_id:'demo-2',oda_number:'ODA/2026/12',supplier_id:'supplier-1',status:'confermato',issue_date:'2026-12-01',order_id:'job-1',suppliers:{name:'Àlpina'},orders:{order_code:'C-001'},notes:'Montaggio completo',total:9999} as PurchaseOrder;
const rfq={id:'rfq-1',company_id:'demo-2',rfq_number:'RDO/2026/12',titolo:'Fornitura serramenti',note:'Sopralluogo necessario',orders:{order_code:'C-002'}} as SupplierRfq;
function setup(kind:'oda'|'rfq'='oda',ids:readonly string[]=['oda-1']){
 const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
 let enabled=true;
 const useContents=kind==='oda'?usePurchaseOrderSearchContents:useSupplierRfqSearchContents;
 function Host(){const query=useContents(ids,enabled);return <>{query.isSearching&&<p role="status">Ricerca in corso</p>}{query.isError&&<p role="alert">{query.error instanceof Error?query.error.message:'Errore'}</p>}{query.data&&<output aria-label="Unità complete">{JSON.stringify([...query.data])}</output>}</>;}
 const element=()=><QueryClientProvider client={client}><Host /></QueryClientProvider>;
 const view=render(element());return {...view,client,redraw:()=>view.rerender(element()),disable:()=>{enabled=false;view.rerender(element());}};
}
beforeEach(()=>{state.company='demo-2';state.allowed=true;state.costs=true;state.loading=false;state.permissionError=false;state.calls=[];state.read=null;});
afterEach(cleanup);
describe('ricerca acquisti e offerte nei contenuti reali senza modificare le tabelle',()=>{
 it('misura lettura completa di 267 ordini con 5.340 righe e latenza simulata',async()=>{
  const ids=Array.from({length:267},(_,i)=>`parent-${i}`);
  const rows=ids.flatMap(id=>Array.from({length:20},(_,i)=>({id:`${id}-${i}`,purchase_order_id:id,description:`Tubo zincato ${i}`})));
  let pending=0,maxPending=0;
  state.read=async request=>{
    pending++;maxPending=Math.max(maxPending,pending);
    await new Promise(resolve=>setTimeout(resolve,5));pending--;
    return {data:rows.filter(row=>request.parents.includes(row.purchase_order_id)).slice(request.from,request.to+1),error:null};
  };
  const baselineStart=performance.now();
  const baseline=[];
  for(let offset=0;offset<ids.length;offset+=100) baseline.push(...await readPurchasingSearchRows('purchase_order_items','id, description','purchase_order_id',ids.slice(offset,offset+100),'demo-2',new AbortController().signal));
  const baselineMs=performance.now()-baselineStart,baselineRequests=state.calls.length;
  state.calls=[];maxPending=0;
  const start=performance.now();
  const actual=await readPurchasingSearchRows('purchase_order_items','id, description','purchase_order_id',ids,'demo-2',new AbortController().signal);
  console.info('PURCHASING_READ_BENCH',JSON.stringify({parents:ids.length,rows:actual.length,requests:state.calls.length,baselineRequests,baselineMs:Math.round(baselineMs*10)/10,maxConcurrent:maxPending,elapsedMs:Math.round((performance.now()-start)*10)/10}));
  expect(actual).toEqual(baseline);expect(actual).toHaveLength(5340);expect(state.calls).toHaveLength(13);
  expect(new Set(actual.map(row=>row.id)).size).toBe(5340);expect(maxPending).toBe(3);
 });
 it('misura una RDO con righe, inviti e note di preventivo completi su 129 documenti',async()=>{
  const ids=Array.from({length:129},(_,i)=>`rfq-${i}`);
  const items=ids.flatMap(id=>Array.from({length:20},(_,i)=>({id:`${id}-item-${i}`,rfq_id:id,descrizione:`Serramento PVC ${i}`})));
  const invites=ids.flatMap(id=>Array.from({length:3},(_,i)=>({id:`${id}-invite-${i}`,rfq_id:id,note:'Consegna cantiere'})));
  const quotes=invites.flatMap(invite=>Array.from({length:20},(_,i)=>({id:`${invite.id}-quote-${i}`,rfq_supplier_id:invite.id,rfq_item_id:`${invite.rfq_id}-item-${i}`,note:'Maniglia bianca'})));
  state.read=async request=>{
    await new Promise(resolve=>setTimeout(resolve,5));
    const all=request.table==='supplier_rfq_items'?items:request.table==='supplier_rfq_suppliers'?invites:quotes;
    const column=request.table==='supplier_rfq_quotes'?'rfq_supplier_id':'rfq_id';
    return {data:all.filter(row=>request.parents.includes((row as Record<string,string>)[column])).slice(request.from,request.to+1),error:null};
  };
  const start=performance.now();
  const [readItems,readInvites]=await Promise.all([
    readPurchasingSearchRows('supplier_rfq_items','id','rfq_id',ids,'demo-2',new AbortController().signal),
    readPurchasingSearchRows('supplier_rfq_suppliers','id','rfq_id',ids,'demo-2',new AbortController().signal),
  ]);
  const readQuotes=await readPurchasingSearchRows('supplier_rfq_quotes','id','rfq_supplier_id',readInvites.map(row=>String(row.id)),'demo-2',new AbortController().signal);
  const complete=buildPurchasingSearchContents('rfq',readItems,readInvites,readQuotes);
  expect(complete.size).toBe(129);expect(readItems).toHaveLength(2580);expect(readQuotes).toHaveLength(7740);
  console.info('RFQ_READ_BENCH',JSON.stringify({parents:ids.length,items:readItems.length,invites:readInvites.length,quotes:readQuotes.length,requests:state.calls.length,elapsedMs:Math.round((performance.now()-start)*10)/10}));
 });
 it('riusa i token preparati senza cambiare risultati tra righe, frasi ed esclusioni',()=>{
  const documents=Array.from({length:267},(_,i)=>purchaseOrderSearchFields({...oda,id:`oda-${i}`},Array.from({length:20},(_,j)=>[`Tubo zincato ${j}x${j} mm`, `COD-${i}-${j}`,j===19?'Trattamento bianco speciale':'Verniciatura nera'])));
  const queries=['tubo zincato','"trattamento bianco"','tubo -nero','assente','20x20','COD-266-19','"verniciatura nera"'];
  const startPrepare=performance.now();const prepared=documents.map(prepareDocumentSearchFields);const preparationMs=performance.now()-startPrepare;
  const startCold=performance.now();const cold=queries.map(text=>{const query=compileDocumentSearch(text);return documents.map(fields=>query.matches(fields));});const coldMs=performance.now()-startCold;
  const startWarm=performance.now();const warm=queries.map(text=>{const query=compileDocumentSearch(text);return prepared.map(fields=>query.matchesPrepared(fields));});const warmMs=performance.now()-startWarm;
  expect(warm).toEqual(cold);
  console.info('PURCHASING_CPU_BENCH',JSON.stringify({documents:documents.length,rows:5340,queries:queries.length,preparationMs:Math.round(preparationMs),beforeMs:Math.round(coldMs),afterMs:Math.round(warmMs)}));
 });
 it('un errore di un batch cancella gli altri batch concorrenti senza risultato parziale',async()=>{
  const ids=Array.from({length:201},(_,i)=>`parent-${i}`);
  state.read=async request=>{
    if(request.parents[0]==='parent-0') return {data:null,error:{code:'42501'}};
    await new Promise(resolve=>request.signal.addEventListener('abort',resolve,{once:true}));
    return {data:[],error:null};
  };
  await expect(readPurchasingSearchRows('purchase_order_items','id','purchase_order_id',ids,'demo-2',new AbortController().signal)).rejects.toThrow('Non hai accesso');
  expect(state.calls).toHaveLength(3);expect(state.calls.slice(1).every(call=>call.signal.aborted)).toBe(true);
 });
 it('attende i permessi e mostra errore esplicito quando non possono essere caricati',async()=>{
  state.loading=true;
  const view=setup();
  expect(screen.getByText('Ricerca in corso')).toBeTruthy();expect(state.calls).toHaveLength(0);
  state.loading=false;state.permissionError=true;view.redraw();
  expect(screen.getByRole('alert').textContent).toContain('Permessi non disponibili');expect(screen.queryByText('Ricerca in corso')).toBeNull();
  state.permissionError=false;view.redraw();
  await waitFor(()=>expect(screen.getByLabelText('Unità complete')).toBeTruthy());
 });
 it('mantiene il filtro fase da materiali originali quando soltanto la riga OdA corrisponde',()=>{
  const original=[{id:'m1',phase_id:'fase-1',odaIds:['oda-1'],rfqId:null,name:'Materiale origine diverso'}] as MaterialeAcquisti[];
  const criteria={...FILTRI_VUOTI,fase:'fase-1',cerca:''};
  const matching=compileDocumentSearch('zincato').matches(purchaseOrderSearchFields(oda,[['Tubo zincato']]));
  expect(matching).toBe(true);
  const candidates=filtraOda([oda],original,criteria,'2026-12-01');
  const board=costruisciPipeline({materiali:[],rfqs:[],contatori:{},oda:candidates,filtri:{...criteria,fase:null},oggi:'2026-12-01'});
  expect(board.flatMap(column=>column.carte).map(card=>card.id)).toContain('oda-1');
 });
 it('cerca codici, note e una frase completa, senza unire prodotti diversi né aggiungere prezzi',()=>{
  const contents=buildPurchasingSearchContents('oda',[
   {id:'a',purchase_order_id:'oda-1',description:'Tubi zincati 30x30',sku:'AB-123'},
   {id:'b',purchase_order_id:'oda-1',description:'Pannelli in legno 20x20',notes:'Trattamento speciale'},
  ]);
  const fields=purchaseOrderSearchFields(oda,contents.get('oda-1'));
  expect(compileDocumentSearch('tubi 20x20').matches(fields)).toBe(false);
  expect(compileDocumentSearch('zincato AB-123').matches(fields)).toBe(true);
  expect(compileDocumentSearch('"montaggio completo"').matches(fields)).toBe(true);
  expect(compileDocumentSearch('alpina').matches(fields)).toBe(true);
  expect(compileDocumentSearch('9999').matches(fields)).toBe(false);
  const filtered=filtraOda([oda],[],{...FILTRI_VUOTI,cerca:'',stato:'attivi'},'2026-12-01').filter(order=>compileDocumentSearch('AB-123').matches(purchaseOrderSearchFields(order,contents.get(order.id))));
  expect(filtered.map(order=>order.id)).toEqual(['oda-1']);
  expect(filtraOda(filtered,[],{...FILTRI_VUOTI,cerca:'',fornitore:'other'},'2026-12-01')).toEqual([]);
 });
 it('note di un’offerta appartengono a una riga solo tramite entrambi i collegamenti verificabili',()=>{
  const contents=buildPurchasingSearchContents('rfq',[
   {id:'item-1',rfq_id:'rfq-1',descrizione:'Serramento PVC 120x140 cm',sku:'PVC-01'},
   {id:'item-2',rfq_id:'other',descrizione:'Porta blindata'},
  ],[{id:'invite-1',rfq_id:'rfq-1',suppliers:{name:'Rossi'},note:'Consegna speciale'}],[
   {id:'quote-1',rfq_item_id:'item-1',rfq_supplier_id:'invite-1',note:'Maniglia bianca'},
   {id:'quote-2',rfq_item_id:'item-2',rfq_supplier_id:'invite-1',note:'SEGRETO-ALTRO'},
  ]);
  const fields=rfqSearchFields(rfq,contents.get('rfq-1'));
  expect(compileDocumentSearch('pvc maniglia Rossi').matches(fields)).toBe(true);
  expect(compileDocumentSearch('"consegna speciale"').matches(fields)).toBe(true);
  expect(compileDocumentSearch('SEGRETO-ALTRO').matches(fields)).toBe(false);
 });
 it('carica tutte le pagine figlie e trova anche la riga1001 invece di affidarsi all’embed',async()=>{
  const data=Array.from({length:1001},(_,i)=>({id:`item-${i}`,purchase_order_id:'oda-1',description:i===1000?'ULTIMA-RIGA-1001':'materiale'}));
  state.read=request=>({data:data.slice(request.from,request.to+1),error:null});
  setup();
  expect(await screen.findByLabelText('Unità complete')).toHaveTextContent('ULTIMA-RIGA-1001');
  expect(state.calls.map(call=>call.from)).toEqual([0,500,1000]);
  expect(state.calls.every(call=>call.company==='demo-2'&&call.parents.includes('oda-1'))).toBe(true);
  expect(state.calls.every(call=>!/(unit_price|line_total|totale_offerto)/.test(call.columns))).toBe(true);
 });
 it('un errore nella seconda pagina non pubblica righe parziali e cancellare la ricerca ripristina lo stato normale',async()=>{
  state.read=request=>request.from===0?{data:Array.from({length:500},(_,i)=>({id:`item-${i}`,purchase_order_id:'oda-1',description:'PARZIALE'})),error:null}:{data:null,error:{code:'42501'}};
  const view=setup();
  expect(await screen.findByRole('alert')).toHaveTextContent('Non hai accesso');
  expect(screen.queryByLabelText('Unità complete')).toBeNull();
  view.disable();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Ricerca in corso')).toBeNull();
 });
 it('i parent sono letti in batch100 sotto la stessa azienda',async()=>{
  setup('oda',Array.from({length:201},(_,i)=>`oda-${i}`));
  await screen.findByLabelText('Unità complete');
  expect(state.calls.map(call=>call.parents.length)).toEqual([100,100,1]);
 });
 it('la revoca del permesso corrente elimina i contenuti precedenti dalla cache utilizzabile',async()=>{
  state.read=()=>({data:[{id:'a',purchase_order_id:'oda-1',description:'RISERVATO'}],error:null});
  const view=setup();
  expect(await screen.findByLabelText('Unità complete')).toHaveTextContent('RISERVATO');
  state.allowed=false;view.redraw();
  expect(await screen.findByRole('alert')).toHaveTextContent('Non hai accesso');
  expect(screen.queryByLabelText('Unità complete')).toBeNull();
 });
 it('il cambioazienda cancella la richiesta pendente senza trasferire contenuti',async()=>{
  let first:AbortSignal|undefined;
  state.read=request=>request.company==='demo-2'?new Promise(resolve=>{first=request.signal;request.signal.addEventListener('abort',()=>resolve({data:[],error:null}));}):{data:[{id:'b',purchase_order_id:'oda-1',description:'AZIENDA-B'}],error:null};
  const view=setup();await waitFor(()=>expect(state.calls).toHaveLength(1));
  state.company='other';view.redraw();
  await waitFor(()=>expect(first?.aborted).toBe(true));
  expect(await screen.findByLabelText('Unità complete')).toHaveTextContent('AZIENDA-B');
 });
 it('oltre20000righe fallisce con istruzione di restringere i filtri senza dati parziali',async()=>{
  state.read=request=>({data:Array.from({length:500},(_,i)=>({id:`item-${request.from+i}`,purchase_order_id:'oda-1',description:'materiale'})),error:null});
  setup();expect(await screen.findByRole('alert')).toHaveTextContent('20.000 righe');
  expect(screen.getByRole('alert')).toHaveTextContent('Seleziona meno documenti');
  expect(screen.queryByLabelText('Unità complete')).toBeNull();
 });
 it('una ricerca senza parent non rimane in caricamento',async()=>{
  setup('oda',[]);expect(await screen.findByLabelText('Unità complete')).toHaveTextContent('[]');
  expect(screen.queryByText('Ricerca in corso')).toBeNull();expect(state.calls).toHaveLength(0);
 });
});
