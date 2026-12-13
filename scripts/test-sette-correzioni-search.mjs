import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createSearchDatabase,asSearchUser,COMPANY_A,COMPANY_B} from './search-engine-fixture.mjs';
const db=await createSearchDatabase({performancePatch:true});
const id=n=>`00000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
const q=(terms,mode)=>({version:1,raw:terms.join(' '),terms,phrases:[],excluded:[],filters:[],errors:[],...(mode?{mode}:{})});
let checks=0;
try {
 await db.exec(await readFile(new URL('../supabase/migrations/20290810110100_fatture_ricerca_parziale.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20290810110100_fatture_ricerca_parziale.sql',import.meta.url),'utf8'));checks++; // Una ripetizione del rilascio deve essere idempotente.
 for (const [n,company,numero] of [[1,COMPANY_A,'FT-2026-00123'],[2,COMPANY_A,'FT-2026-00456'],[3,COMPANY_B,'FT-2026-00123']]) {
  await db.query(`insert into fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,righe) values($1,$2,$3,'2026-12-01','Rossi Materiali',$4)`,[id(n),company,numero,JSON.stringify([{descrizione:n===2?'Vite M80 DN500':'Tubo zincato Vite M8 DN50'}])]);
 }
 await db.query(`insert into documenti_fiscali(id,company_id,numero,data_emissione,cliente_snapshot,tipo,stato,righe) values($1,$2,'FT-2026-00123','2026-12-01','{"ragione_sociale":"Rossi Materiali"}','fattura','emessa','[{"descrizione":"Tubo zincato"}]')`,[id(4),COMPANY_A]);
 await asSearchUser(db);
 for (const direction of ['ricevute','emesse']) for(const mode of [undefined,'ids']) for (const term of ['tub','ross','123','tubo']) {
  const {rows}=await db.query('select public.search_invoice_documents($1,$2,$3,25,0) result',[COMPANY_A,direction,JSON.stringify(q([term],mode))]);
  assert.ok(rows[0].result.results.some(x=>x.id===id(direction==='ricevute'?1:4)),`${direction}/${mode}/${term}`);
  assert.ok(!rows[0].result.results.some(x=>x.id===id(3)),'isolamento azienda B');checks+=2;
 }
 for(const term of ['m8','dn50']) {
  const result=(await db.query('select public.search_invoice_documents($1,$2,$3,25,0) result',[COMPANY_A,'ricevute',JSON.stringify(q([term],'ids'))])).rows[0].result;
  assert.deepEqual(result.results.map(x=>x.id),[id(1)]);checks++;
 }
 const one=async offset=>(await db.query('select public.search_invoice_documents($1,$2,$3,1,$4) result',[COMPANY_A,'ricevute',JSON.stringify(q(['ross'],'ids')),offset])).rows[0].result;
 const first=await one(0),second=await one(1);
 assert.equal(first.hasMore,true);assert.notEqual(first.results[0].id,second.results[0].id);checks+=2;
 for(const field of ['fornitore','fattura']) {
  const parsed={...q([], 'ids'),raw:field,filters:[{field,operator:':',value:field==='fornitore'?'ross':'123'}]};
  const r=(await db.query('select public.search_invoice_documents($1,$2,$3,25,0) result',[COMPANY_A,'ricevute',JSON.stringify(parsed)])).rows[0].result;
  assert.ok(r.results.some(x=>x.id===id(1)));checks++;
 }
 await mkdir(new URL('../output/sette-correzioni/',import.meta.url),{recursive:true});
 await writeFile(new URL('../output/sette-correzioni/search-report.json',import.meta.url),JSON.stringify({checks,environment:'PostgreSQL PGlite isolato',passed:true},null,2));
 console.log(`${checks} verifiche ricerca parziale, paginazione e isolamento: PASS`);
} finally {await db.close();}
