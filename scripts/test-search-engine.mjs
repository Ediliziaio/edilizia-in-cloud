import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {createSearchDatabase,asSearchUser,COMPANY_A,COMPANY_B} from './search-engine-fixture.mjs';
const db=await createSearchDatabase();
const id=n=>`00000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
let checks=0;
const check=(condition,message)=>{assert.ok(condition,message);checks++};
const q=(terms=[],filters=[],extra={})=>({version:1,raw:terms.join(' '),terms,phrases:[],excluded:[],filters,errors:[],...extra});
async function search(query,direction='ricevute',limit=25,offset=0,company=COMPANY_A){return (await db.query('select public.search_invoice_documents($1,$2,$3::jsonb,$4,$5) result',[company,direction,JSON.stringify(query),limit,offset])).rows[0].result;}
try {
 const fixtures=JSON.parse(await readFile(new URL('../shared/search/fixtures.json',import.meta.url),'utf8'));
 for(const fixture of fixtures){const actual=(await db.query('select search_private.tokens($1) tokens',[fixture.text??fixture.input])).rows[0].tokens;assert.deepEqual(actual,fixture.tokens??fixture.expected,JSON.stringify(fixture));checks++;}
 const documents=[
 {n:1,number:'001/2026',supplier:'Rossi Edilizia',total:1250.5,rows:[{descrizione:'Tubi zincati 30x30',codice_articolo:'AB-123',prezzo_unitario:20,aliquota_iva:22},{descrizione:'Pannelli legno 20x20',prezzo_unitario:30,aliquota_iva:22}]},
 {n:2,number:'002/2026',supplier:'Rossi Edilizia',total:200,rows:[{descrizione:'Tubi zincati 20x20',codice_articolo:'000123',prezzo_unitario:10,aliquota_iva:22}]},
 {n:3,number:'003/2026',supplier:'Bianchi',total:20,rows:[{descrizione:'Vite M80 DN500 potenza 6 kWh 125 mm 250 kg'}]},
 {n:4,number:'004/2026',supplier:'Bianchi',total:220,rows:[{descrizione:'Vite M8 DN50 potenza 6 kW 12,5 mm 25 kg'}]},
 {n:5,number:'005/2026',supplier:'Bianchi',total:500,rows:[{descrizione:'Serramento PVC 1200x1400 mm'}]},
 {n:6,number:'006/2026',supplier:'Bianchi',total:100,rows:[{descrizione:'Serramento PVC 1400x1200 mm'}]},
 ];
 for(const d of documents)await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,totale_documento,stato,righe) values($1,$2,$3,'2026-11-30',$4,$5,'ricevuta',$6)`,[id(d.n),COMPANY_A,d.number,d.supplier,d.total,JSON.stringify(d.rows)]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe) values($1,$2,'SECRET','2026-11-30','Segreto azienda B','ricevuta','[{"descrizione":"Tubi zincati 20x20"}]')`,[id(99),COMPANY_B]);
 await asSearchUser(db);
 check((await search(q(['tubo','20x20']))).results.map(r=>r.id).join()===id(2),'Products from different rows must not merge');
 check((await search(q(['m8']))).results.map(r=>r.id).join()===id(4),'M8 must not match M80');
 check((await search(q(['dn50']))).results.map(r=>r.id).join()===id(4),'DN50 must not match DN500');
 check((await search(q(['6kw']))).results.map(r=>r.id).join()===id(4),'kW must not match kWh');
 check((await search(q(['12.5mm']))).results.map(r=>r.id).join()===id(4),'decimal millimetres preserved');
 check((await search(q(['25000g']))).results.map(r=>r.id).join()===id(4),'mass conversion is exact');
 check((await search(q(['1200x1400mm']))).results.map(r=>r.id).join()===id(5),'Dimension orientation preserved');
 check((await search(q(['ab-123']))).results.map(r=>r.id).join()===id(1),'Product code exact');
 check((await search(q(['ab123']))).results.length===0,'No aggressive code compaction');
 check((await search(q(['123']))).results.length===0,'Leading zeros preserved');
 check((await search(q(['tubo'],[{field:'prezzo',operator:'<',value:'15'}]))).results.map(r=>r.id).join()===id(2),'Price and description on same original line');
 check((await search(q([],[{field:'importo',operator:'=',value:'20'}]))).results.map(r=>r.id).join()===id(3),'Money exact, not substring');
 check((await search(q(['tubo'],[{field:'fornitore',operator:':',value:'Rossi'},{field:'anno',operator:':',value:'2026'}]))).results.length===2,'Header filters combine with line terms');
 check((await search(q([],[{field:'anno',operator:':',value:'2026'}]))).results.every(r=>r.id!==id(99)),'RPC tenant isolation');
 check((await db.query('select * from search_private.invoice_units where company_id=$1',[COMPANY_B])).rows.length===0,'Direct private table does not leak another tenant');
 const first=await search(q([],[{field:'anno',operator:':',value:'2026'}]),'ricevute',2,0),second=await search(q([],[{field:'anno',operator:':',value:'2026'}]),'ricevute',2,2);
 check(first.results.every(r=>r.match_count===1&&r.matches[0]?.field==='filtri_documento'),'Document-only filters show one explicit filter match, not every invoice line');
 check(first.hasMore&&second.results.every(r=>!first.results.some(a=>a.id===r.id)),'Stable pagination without duplicates');
 await asSearchUser(db,COMPANY_A,{billing:false});
 check((await search(q([],[{field:'anno',operator:':',value:'2026'}]))).results.length===0,'Revoking billing hides results');
 check((await db.query('select * from search_private.invoice_units')).rows.length===0,'Revoking billing hides snippets directly');
 await db.exec('reset role');
 await db.query(`update public.fatture_ricevute set righe='[{"descrizione":"Materiale aggiornato"}]' where id=$1`,[id(2)]);
 await asSearchUser(db);
 check((await search(q(['20x20','tubo']))).results.length===0,'Incremental update removes stale terms');
 await db.exec('reset role');await db.query('delete from public.fatture_ricevute where id=$1',[id(4)]);await asSearchUser(db);
 check((await search(q(['m8']))).results.length===0,'Delete removes stale index');
 for(const bad of [{...q(),version:2},{...q(),filters:[{field:'injected',operator:':',value:'x'}]},{...q(),terms:[1]},{...q(),terms:Array(21).fill('a')}]){await assert.rejects(search(bad));checks++;}
 await assert.rejects(db.query(`select search_private.index_invoice('ricevute',$1)`,[id(1)]));checks++;
 // Native/imported source and XML cases, all local synthetic records.
 await db.exec('reset role');
 await db.query(`insert into public.documenti_fiscali(id,company_id,numero,data_emissione,cliente_snapshot,totale_documento,stato,righe) values($1,$2,'NC/2026/7','2026-11-30','{"nome":"Mario","cognome":"Rossi","ragione_sociale":""}',20,'emessa','[{"descrizione":"Pratiche edilizie", "prezzo_unitario":20,"aliquota_iva":"22"}]')`,[id(201),COMPANY_A]);
 await db.query(`insert into public.invoices(id,company_id,invoice_number,issue_date,client_company_name,total,status) values($1,$2,'IMP/2026/1','2026-11-30','Cliente Importato',100,'paid')`,[id(202),COMPANY_A]);
 await db.query(`insert into public.invoice_lines(id,invoice_id,description,product_code,unit_price,quantity,tax_rate,line_net,sort_order) values($1,$2,'Secretline tubo PVC','IMP-01',20,5,22,100,0)`,[id(203),id(202)]);
 const xml=`<FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Causale>Corpo sbagliato</Causale></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Prodotto estraneo</Descrizione></DettaglioLinee></DatiBeniServizi></FatturaElettronicaBody><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Causale>Consegna cantiere Giulia</Causale></DatiGeneraliDocumento><DatiDDT><NumeroDDT>158/2026</NumeroDDT><RiferimentoNumeroLinea>7</RiferimentoNumeroLinea></DatiDDT></DatiGenerali><DatiBeniServizi><DettaglioLinee><NumeroLinea>7</NumeroLinea><CodiceArticolo><CodiceValore>XML-007</CodiceValore></CodiceArticolo><Descrizione>Tubi zincati 20x20</Descrizione><PrezzoUnitario>20.00</PrezzoUnitario><PrezzoTotale>100.00</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee></DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>`;
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,xml_raw,indice_corpo) values($1,$2,'XML/2026/7','2026-11-30','Fornitore XML','ricevuta',$3,1)`,[id(204),COMPANY_A,xml]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,xml_raw) values($1,$2,'BROKEN','2026-11-30','Fornitore XML','ricevuta','<broken>')`,[id(205),COMPANY_A]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,xml_raw) values($1,$2,'XXE','2026-11-30','Fornitore XML','ricevuta',$3)`,[id(206),COMPANY_A,'<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><x>&xxe;</x>']);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,cedente_ragione_sociale) values($1,$2,'NO-DATE','Senza stato')`,[id(207),COMPANY_A]);
 await asSearchUser(db);
 check((await search(q(['estraneo']))).results.length===0,'Logical XML invoice body remains isolated');
 const xmlMatch=(await search(q(['tubo','20x20']))).results.find(r=>r.id===id(204));
 check(xmlMatch?.matches.some(m=>m.field==='riga_xml'&&m.line===7),'XML line source and original number');
 check((await search(q(['158/2026']))).results.some(r=>r.id===id(204)),'XML DDT references indexed');
 check((await search(q(['tubo'],[{field:'prezzo',operator:'=',value:'20'},{field:'iva',operator:'=',value:'22'},{field:'articolo',operator:':',value:'XML-007'}]))).results.some(r=>r.id===id(204)),'XML-only typed price, VAT and code on the same row');
 check((await search(q(['20']))).results.some(r=>r.id===id(204)&&r.matches.some(m=>m.field==='prezzo_unitario_xml')),'Generic money includes derived XML price with provenance');
 check((await search(q(['20']))).results.some(r=>r.id===id(1)&&r.matches.some(m=>m.field==='prezzo_unitario')),'Generic money includes original JSON line price');
 check((await search(q([],[{field:'cliente',operator:':',value:'Mario'}]),'emesse')).results.some(r=>r.id===id(201)),'Personal customer name filter');
 check((await search(q(['ragione_sociale']),'emesse')).results.length===0,'JSON property names are not indexed');
 check(!(await search(q([],[{field:'anno',operator:':',value:'2026'}]))).results.some(r=>r.id===id(207)),'Missing date does not satisfy year');
 check(!(await search(q([],[{field:'stato',operator:':',value:'ricevuta'}]))).results.some(r=>r.id===id(207)),'Missing state does not satisfy explicit state');
 check((await search(q(['secretline']),'emesse')).results.some(r=>r.id===id(202)),'Imported original line searchable');
 await db.exec('reset role');await db.query('update public.invoice_lines set sort_order=2147483647 where id=$1',[id(203)]);await asSearchUser(db);
 check((await search(q(['20']),'emesse')).results.some(r=>r.id===id(202)),'Maximum imported sort order cannot break monetary search');
 await db.exec('reset role;drop policy fixture_read on public.invoice_lines');await asSearchUser(db);
 check((await db.query('select * from public.invoice_lines')).rows.length===0,'Fixture imported line role denied');
 check((await search(q(['secretline']),'emesse')).results.length===0,'Denied imported lines cannot leak through search index');
 check((await db.query(`select * from search_private.invoice_units where unit_key like 'import-line:%'`)).rows.length===0,'Denied imported lines cannot leak through direct index read');
 check((await db.query(`select * from search_private.invoice_postings where unit_key like 'import-line:%'`)).rows.length===0,'Denied imported lines cannot leak through token postings');
 await db.exec(`reset role;create policy fixture_read on public.invoice_lines for select to authenticated using(exists(select 1 from public.invoices i where i.id=invoice_id))`);await asSearchUser(db);
 for(const invalid of [{...q(),version:undefined},{...q(),raw:'%'},{...q(),filters:[{field:'articolo',operator:':',value:'%%%'}]},{...q(),filters:[{field:'fattura',operator:':',value:'---'}]}]){await assert.rejects(search(invalid));checks++;}
 const previous=(await db.query(`select xmin::text version from search_private.invoice_units where document_id=$1 limit 1`,[id(204)])).rows[0].version;
 await db.exec('reset role');await db.query(`update public.fatture_ricevute set stato='pagata',totale_documento=100 where id=$1`,[id(204)]);await asSearchUser(db);
 check((await db.query(`select xmin::text version from search_private.invoice_units where document_id=$1 limit 1`,[id(204)])).rows[0].version===previous,'Financial update does not rebuild or reparse search units');
 const latest=(await search(q(['xml-007']))).results.find(r=>r.id===id(204));check(latest?.stato==='pagata'&&latest.totale===100,'Original financial values remain current without index rebuild');
 await db.exec('reset role');await db.query(`update public.documenti_fiscali set deleted_at=now() where id=$1`,[id(201)]);await asSearchUser(db);
 check((await search(q(['pratiche']),'emesse')).results.length===0,'Soft deletion removes native document units');
 // Search indexing errors must not roll back an invoice or leave stale snippets.
 await db.exec('reset role');
 const savedTokenizer=(await db.query(`select pg_get_functiondef('search_private.tokens(text)'::regprocedure) definition`)).rows[0].definition;
 await db.exec(`create or replace function search_private.tokens(value text) returns text[] language plpgsql immutable strict set search_path='' as $$ begin if value like '%__INDEX_FAIL__%' then raise exception 'Synthetic index failure' using errcode='22000'; end if; return array[value];end $$;`);
 await db.query(`update public.fatture_ricevute set righe='[{"descrizione":"__INDEX_FAIL__"}]' where id=$1`,[id(1)]);
 check((await db.query('select righe from public.fatture_ricevute where id=$1',[id(1)])).rows[0].righe[0].descrizione==='__INDEX_FAIL__','Invoice update commits despite indexing failure');
 check((await db.query('select count(*)::int count from search_private.invoice_units where document_id=$1',[id(1)])).rows[0].count===0,'Index failure removes obsolete search units');
 check((await db.query('select error_code from search_private.index_errors where document_id=$1',[id(1)])).rows[0].error_code==='22000','Operational retry marker contains SQLSTATE');
 await db.exec(savedTokenizer);await db.query(`update public.fatture_ricevute set righe='[{"descrizione":"Articolo ripristinato AB-123"}]' where id=$1`,[id(1)]);
 check((await db.query('select count(*)::int count from search_private.index_errors where document_id=$1',[id(1)])).rows[0].count===0,'Successful retry clears index error marker');
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe) values($1,$2,'INCOMPLETE','2026-11-30','Dati incompleti','ricevuta',$3::jsonb)`,[id(208),COMPANY_A,JSON.stringify([{descrizione:'Articolo valido',numero_linea:'9999999999999999999999999'},{descrizione:'Campo lungo '+ 'x'.repeat(51000)}])]);
 check((await db.query(`select line from search_private.invoice_units where document_id=$1 and unit_key='line:1'`,[id(208)])).rows[0].line===1,'Invalid original line number safely falls back to ordinal');
 check((await db.query(`select count(*)::int count from search_private.invoice_units where document_id=$1 and field='copertura_dati'`,[id(208)])).rows[0].count===1,'Oversized field explicitly marked as partial');
 await assert.rejects(db.query("select search_private.backfill('ricevute',$1,null,null)",[COMPANY_A]));checks++;
 await assert.rejects(db.query("select search_private.backfill(null,$1,null,250)",[COMPANY_A]));checks++;
 const beforeUnits=(await db.query('select count(*)::int count from search_private.invoice_units')).rows[0].count;
 const batch=(await db.query(`select search_private.backfill('ricevute',$1,null,250) result`,[COMPANY_A])).rows[0].result;
 check(batch.processed>0&&batch.processed<=250&&batch.last_id,'Bounded resumable backfill returns cursor');
 check((await db.query('select count(*)::int count from search_private.invoice_units')).rows[0].count===beforeUnits,'Repeating backfill is idempotent');
 await asSearchUser(db);
 check(Array.isArray((await search(q(['20']))).results),'Legacy invalid line number cannot break monetary searches');
 await assert.rejects(db.query('select * from search_private.index_errors'));checks++;
 await assert.rejects(db.query(`select search_private.try_index_invoice('ricevute',$1)`,[id(1)]));checks++;
 // Explicit technical values are searchable; no catalog/brand is inferred.
 await db.exec('reset role');
 await db.query(`update public.fatture_ricevute set righe=$2::jsonb where id=$1`,[id(208),JSON.stringify([{descrizione:'Collante Keraflex',marca:'Mapei',modello:'Maxi S1',materiale:'cementizio',colore:'bianco',dimensioni:'20x20',natura_iva:'N6_3',unita_misura:'m',prezzo_unitario:30}])]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe) values($1,$2,'EXPLICIT','2026-11-30','Prodotti','ricevuta',$3::jsonb)`,[id(209),COMPANY_A,JSON.stringify([{descrizione:'Keraflex Maxi S1',prezzo_unitario:30},{descrizione:'Cemento',prezzo_unitario:10},{descrizione:'Acciaio',prezzo_unitario:15}])]);
 await db.query(`update public.invoice_lines set unit='m2',tax_nature='N6_3' where id=$1`,[id(203)]);
 await asSearchUser(db);
 check((await search(q(['mapei']))).results.map(r=>r.id).join()===id(208),'Only explicitly stored brand matches; product name never invents brand');
 check((await search(q(['n6_3']))).results.some(r=>r.id===id(208)),'JSON line nature is searchable');
 check((await search(q(['n6_3']),'emesse')).results.some(r=>r.id===id(202)),'Imported original tax nature is searchable');
 check((await search(q(['20x20']))).results.some(r=>r.id===id(208)),'Explicit dimensional field is searchable');
 check(!(await search(q(['20x20mm']))).results.some(r=>r.id===id(208)),'Quantity unit is never attributed to a separate dimensional field');
 await assert.rejects(search(q([],[{field:'fornitore',operator:':',value:'Prodotti'}],{excluded:['cemento']})));checks++;
 const rowExcluded=(await search(q([],[{field:'prezzo',operator:'<',value:'20'}],{excluded:['cemento']}))).results.find(r=>r.id===id(209));
 check(rowExcluded?.matches.some(m=>m.text==='Acciaio')&&!rowExcluded.matches.some(m=>m.text==='Cemento'),'Negative term applies to the same price-filtered line');
 // A controlled local volume test: time is illustrative, never claimed as live p95.
 await db.exec('reset role');
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,totale_documento,stato,righe) select md5('bench'||n)::uuid,$1,'BENCH-'||n,'2025-01-01','Volume test',n,'ricevuta',jsonb_build_array(jsonb_build_object('descrizione','materiale campione '||n)) from generate_series(1,1000)n`,[COMPANY_A]);
 await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe) values($1,$2,'EXACT-OLD','2000-01-01','Esatta vecchia','contabilizzata','[{"descrizione":"Materiale"}]'),($3,$2,'HEADER-EXACT','2030-01-01','Materiale','ricevuta','[{"descrizione":"Altra lavorazione"}]')`,[id(301),COMPANY_A,id(302)]);
 await db.exec('analyze search_private.invoice_units;analyze search_private.invoice_postings');await asSearchUser(db);
 const broad=await search(q(['materiale']));
 check(broad.results[0]?.id===id(301)&&broad.results[0]?.score===120,'Rare older exact row outranks 1000 newer common rows');
 check(broad.results.length===25&&broad.hasMore,'Common query pages more than 201 candidate documents');
 check(!broad.results.some(r=>r.id===id(302)),'Exact header rank80 stays below row rank100');
 const broadSecond=await search(q(['materiale']),'ricevute',25,25);
 check(broadSecond.results.every(r=>!broad.results.some(a=>a.id===r.id)),'Broad source-first pages never repeat IDs');
 check((await search(q([],[{field:'stato',operator:':',value:'CONTABILIZZATA'}]))).results.some(r=>r.id===id(301)),'State comparison normalizes case without inventing mappings');
 async function reference(query,limit=25,offset=0){
  const terms=query.terms,phrases=query.phrases,excluded=query.excluded;
  return(await db.query(`with raw as(
   select d.source,d.id,d.data,case when u.line is not null then 100 else 60 end+case when cardinality($2::text[])>0 and u.tokens=$2::text[] then 20 else 0 end score
   from search_private.invoice_units u join search_private.documents d on d.source=u.source and d.id=u.document_id and d.company_id=u.company_id
   where d.company_id=$1 and d.source='ricevute' and u.field not in ('copertura_xml','copertura_dati')
   and u.tokens @> $2::text[] and not(u.tokens && $3::text[])
   and not exists(select 1 from unnest($4::text[]) phrase where position(' '||phrase||' ' in ' '||array_to_string(u.tokens,' ')||' ')=0)
   and search_private.filters_match(d.doc,d.source,u.unit_key,$5::jsonb)
  ) select source,id,max(score)::integer score from raw group by source,id,data order by max(score)desc,data desc,id,source limit $6 offset $7`,[COMPANY_A,terms,excluded,phrases,JSON.stringify(query.filters),limit,offset])).rows;
 }
 for(const query of [q(['materiale']),q([] ,[],{phrases:['materiale campione']}),q(['materiale'],[],{excluded:['999']}),q(['materiale'],[{field:'fornitore',operator:':',value:'Volume test'}]),q(['materiale'],[{field:'anno',operator:':',value:'2025'}])]){
  const actual=(await search(query)).results.map(({source,id,score})=>({source,id,score}));
  assert.deepEqual(actual,await reference(query),'Banded document-first must equal full-reference ranking/filtering');checks++;
 }

 const durations=[];for(let i=0;i<10;i++){const start=performance.now();await search(q(['ab-123']));durations.push(performance.now()-start);}
 const baselinePlan=(await db.query(`explain (analyze,buffers,format json) select source,document_id from search_private.invoice_units where company_id=$1 and tokens @> array['ab-123']::text[]`,[COMPANY_A])).rows;
 const queryPlan=(await db.query(`explain (analyze,buffers,format json) select i.source,i.document_id from search_private.invoice_postings p join search_private.invoice_units i on i.source=p.source and i.document_id=p.document_id and i.unit_key=p.unit_key where p.company_id=$1 and p.token='ab-123' and i.tokens @> array['ab-123']::text[]`,[COMPANY_A])).rows;
 await db.exec('reset role');
 const indexBytes=(await db.query(`select pg_total_relation_size('search_private.invoice_units')::bigint bytes`)).rows[0].bytes;
 const postingBytes=(await db.query(`select pg_total_relation_size('search_private.invoice_postings')::bigint bytes`)).rows[0].bytes;
 const postingCount=(await db.query('select count(*)::int count from search_private.invoice_postings')).rows[0].count;
 const report={checks,queryPlan,baselinePlan,indexBytes,postingBytes,totalSearchBytes:indexBytes+postingBytes,postingCount,documents:(await db.query('select count(*)::int count from public.fatture_ricevute')).rows[0].count,units:(await db.query('select count(*)::int count from search_private.invoice_units')).rows[0].count,latencyMs:{min:Math.min(...durations),median:durations.sort((a,b)=>a-b)[5],max:Math.max(...durations)},environment:'PGlite local synthetic RLS fixture; not production performance'};
 const sourceCount=(await db.query('select count(*)::int count from public.fatture_ricevute')).rows[0].count;
 await db.exec(await readFile(new URL('../supabase/search-engine/rollback.sql',import.meta.url),'utf8'));
 check((await db.query('select count(*)::int count from public.fatture_ricevute')).rows[0].count===sourceCount,'Rollback preserves original invoices');
 check((await db.query("select to_regnamespace('search_private') is null removed")).rows[0].removed,'Rollback removes only derived search schema');
 report.checks=checks;console.log(JSON.stringify({...report,queryPlan:'See output/search-engine/sql-test-report.json',baselinePlan:'See report for direct-RLS comparison'},null,2));
 await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});await writeFile(new URL('../output/search-engine/sql-test-report.json',import.meta.url),JSON.stringify(report,null,2));
} finally {await db.close();}
