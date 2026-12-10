import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {COMPANY_A,COMPANY_B,USER_A} from './search-engine-fixture.mjs';
export async function exerciseIdsMatrix(db){
 let checks=0;
 const check=(v,m)=>{assert.ok(v,m);checks++;};
 const id=n=>`03000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
 const query=(terms=[],filters=[],extra={})=>({version:1,raw:terms.join(' '),terms,phrases:[],excluded:[],filters,errors:[],...extra});
 const auth=async(billing=true)=>{await db.exec('reset role');await db.query("select set_config('app.company',$1,false),set_config('app.user',$2,false),set_config('app.billing',$3,false)",[COMPANY_A,USER_A,billing?'true':'false']);await db.exec('set role authenticated');};
 const call=async(q,direction,limit,offset,mode=false,company=COMPANY_A)=>(await db.query('select public.search_invoice_documents($1,$2,$3::jsonb,$4,$5) result',[company,direction,JSON.stringify(mode?{...q,mode:'ids'}:q),limit,offset])).rows[0].result;
 await db.exec('reset role');
 const cases=[
  [{descrizione:'Tubi zincati 30x30',prezzo_unitario:20},{descrizione:'Pannelli legno 20x20',prezzo_unitario:30}],
  [{descrizione:'Tubi zincati 20x20',codice_articolo:'000123',prezzo_unitario:10,aliquota_iva:22}],
  [{descrizione:'Vite M8 DN50 potenza 6 kW 12,5 mm 25 kg',prezzo_unitario:20}],
  [{descrizione:'Vite M80 DN500 potenza 6 kWh 125 mm 250 kg',prezzo_unitario:30}],
  [{descrizione:'Serramento PVC 1200x1400 mm',prezzo_unitario:100}],
  [{descrizione:'Serramento PVC 1400x1200 mm',prezzo_unitario:200}],
 ];
 for(let n=1;n<=138;n++)await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,tipo_documento,totale_documento,righe,note)values($1,$2,$3,$4,'Fornitore matrice','ricevuta',$5,$6,$7::jsonb,'Nota originale matrice')`,[id(n),COMPANY_A,`QA-${n}`,n%3===0?'2025-11-30':'2026-11-30',n===7?'TD04':'TD01',n===7?-20:n%2===0?20:100,JSON.stringify(cases[n-1]??[{descrizione:'Materiale comune matrice',prezzo_unitario:n%4+1,aliquota_iva:22}])]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe)values($1,$2,'FOREIGN','2026-11-30','Riservato','ricevuta','[{"descrizione":"Materiale comune matrice"}]')`,[id(200),COMPANY_B]);
 await db.query(`insert into public.fattura_allegati(id,company_id,fattura_ricevuta_id,file_name,storage_path)values($1,$2,$3,'Scheda ponteggio matrice','qa-matrice/testo.pdf')`,[id(201),COMPANY_A,id(1)]);
 await db.query(`insert into public.document_analysis_results(id,company_id,storage_bucket,storage_path,status,raw_text)values($1,$2,'fatture-allegati','qa-matrice/testo.pdf','success','Allegato speciale matrice')`,[id(202),COMPANY_A]);
 await db.query(`insert into public.ddt_ricezione(id,company_id,numero_ddt)values($1,$2,'DDT-matrice')`,[id(203),COMPANY_A]);
 await db.query(`insert into public.ddt_righe(id,company_id,ddt_ricezione_id,posizione,descrizione)values($1,$2,$3,1,'Materiale correlato matrice')`,[id(204),COMPANY_A,id(203)]);
 await db.query(`insert into public.fattura_ddt(id,company_id,fattura_ricevuta_id,ddt_ricezione_id)values($1,$2,$3,$4)`,[id(205),COMPANY_A,id(2),id(203)]);
 await db.query(`insert into public.fixture_receipt_balances(id,company_id,dovuto,pagato,residuo,stornata)values($1,$2,100,20,80,false)`,[id(2),COMPANY_A]);
 await db.query(`insert into public.documenti_fiscali(id,company_id,numero,data_emissione,cliente_snapshot,stato,righe,totale_documento)values($1,$2,'EM-QA','2026-11-30','{"ragione_sociale":"Cliente matrice"}','bozza','[{"descrizione":"Materiale comune matrice","prezzo_unitario":20}]',100)`,[id(300),COMPANY_A]);
 await db.query(`insert into public.invoices(id,company_id,invoice_number,issue_date,client_company_name,status,total)values($1,$2,'IMP-QA','2026-11-30','Cliente matrice','draft',100)`,[id(300),COMPANY_A]);
 await db.query(`insert into public.invoice_lines(id,invoice_id,description,unit_price,sort_order)values($1,$2,'Materiale comune matrice',20,0)`,[id(301),id(300)]);
 await auth();
 const matrix=[
  ['technical',query(['tubo','20x20'])],['wrong-cross-row',query(['tubo','20x20'],[{field:'fattura',operator:':',value:'QA-1'}])],
  ['code',query(['000123'])],['m8',query(['m8'])],['dimension',query(['1200x1400mm'])],
  ['phrase',query([],[],{phrases:['materiale comune']})],['negative',query(['matrice'],[],{excluded:['correlato']})],
  ['money',query(['20'])],['year-money',query(['20'],[{field:'anno',operator:':',value:'2026'}])],
  ['price-row',query(['tubo'],[{field:'prezzo',operator:'<',value:'15'}])],
  ['header',query([],[{field:'fattura',operator:':',value:'QA-2'}])],
  ['metadata-only',query([],[{field:'anno',operator:':',value:'2026'}])],
  ['row-only',query([],[{field:'prezzo',operator:'<',value:'5'}])],
  ['credit-note',query([],[{field:'fattura',operator:':',value:'QA-7'}])],
  ['attachment',query(['ponteggio'])],['ocr',query(['speciale'])],['related-ddt',query(['correlato'])],
  ['residual',query([],[{field:'anno',operator:':',value:'2026'},{field:'residuo',operator:'>',value:'0'}])],
  ['date',query(['matrice'],[{field:'data_emissione',operator:'>=',value:'2026-01-01'}])],
  ['conflicting-years',query(['matrice'],[{field:'anno',operator:':',value:'2026'},{field:'anno',operator:':',value:'2025'}])],
  ['empty',query(['no-matching-matrix-token'])],['emitted',query(['matrice']), 'emesse'],
 ];
 for(const[label,q,direction='ricevute']of matrix){
  const actual=[];
  for(let offset=0;;offset+=100){
   const legacy=await call(q,direction,100,offset),ids=await call(q,direction,100,offset,true);
   assert.deepEqual(ids.results,legacy.results.map(({id,source})=>({id,source})),`${label}: identifiers and ranking must exactly match legacy`);checks++;
   check(ids.hasMore===legacy.hasMore,`${label}: pagination flag unchanged`);
   check(ids.results.every(r=>Object.keys(r).sort().join()==='id,source'),`${label}: IDs response contains no unused previews or financial fields`);
   actual.push(...ids.results.map(r=>`${r.source}:${r.id}`));
   if(!ids.hasMore)break;if(offset>300)throw Error('Unexpected unbounded test results');
  }
  check(new Set(actual).size===actual.length,`${label}: no page duplication`);
 }
 const repeatedSameConnection=[];
 for(let run=1;run<=6;run++){
  const started=performance.now();const result=await call(query(['matrice'],[{field:'anno',operator:':',value:'2026'}]),'ricevute',100,0,true);
  repeatedSameConnection.push({run,clientLoopbackMs:Number((performance.now()-started).toFixed(3)),count:result.results.length,hasMore:result.hasMore});
 }
 for(const mode of [null,false,1,'documents','arbitrary',{}]){
  await assert.rejects(call({...query(['matrice']),mode},'ricevute',25,0),e=>e.code==='22023');checks++;
 }
 for(const bad of [{...query(),version:2},{...query(),terms:[1]},{...query(),errors:['invalid']},{...query(),terms:Array(21).fill('a')},{...query(),filters:[{field:'bad',operator:':',value:'x'}]}]){
  await assert.rejects(call(bad,'ricevute',25,0,true),e=>e.code==='22023');checks++;
 }
 const foreign=await call(query(['matrice']),'ricevute',100,0,true,COMPANY_B);check(foreign.results.length===0,'IDs mode retains tenant RLS');
 await db.query("select set_config('app.attachments','false',false),set_config('app.analysis','false',false),set_config('app.links','false',false)");
 for(const word of ['ponteggio','speciale','correlato'])check((await call(query([word]),'ricevute',25,0,true)).results.length===0,'Independent attachment/relationship revocation hides IDs');
 await db.query("select set_config('app.payments','false',false)");
 await assert.rejects(call(query([],[{field:'residuo',operator:'>',value:'0'}]),'ricevute',25,0,true),e=>e.code==='42501');checks++;
 await auth(false);check((await call(query(['matrice']),'ricevute',100,0,true)).results.length===0,'Permission revocation hides identifiers');
 await db.exec('reset role');
 await db.query("select set_config('app.attachments','true',false),set_config('app.analysis','true',false),set_config('app.links','true',false),set_config('app.payments','true',false)");
 const errorCount=(await db.query('select count(*)::int n from search_private.index_errors')).rows[0].n;check(errorCount===0,'No hidden index errors during the IDs matrix');
 return {checks,queries:matrix.length,seededReceipts:139,repeatedSameConnection};
}
