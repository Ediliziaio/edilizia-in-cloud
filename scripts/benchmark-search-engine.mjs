import { PGlite } from '@electric-sql/pglite';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fixtureSchema, asSearchUser, COMPANY_A } from './search-engine-fixture.mjs';
import { createHash } from 'node:crypto';

const samples = Number(process.env.SEARCH_BENCH_SAMPLES ?? 20);
if (!Number.isInteger(samples) || samples < 1 || samples > 100) throw Error('Use 1–100 samples.');
const count = Number(process.env.SEARCH_BENCH_DOCUMENTS ?? 10000);
if (!Number.isInteger(count) || count < 1000 || count > 100000) throw Error('Use 1000–100000 local documents.');
const db = new PGlite();
const percentile = (values, p) => [...values].sort((a,b) => a-b)[Math.ceil(values.length*p)-1];
const insert = `insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,totale_documento,righe)
select md5($2||n::text)::uuid,$1,'BENCH-'||n,'2026-11-30','Fornitore campione','ricevuta',100,
 (select jsonb_agg(jsonb_build_object('descrizione',case when r=1 and n%100=0 then 'Tubo zincato 20x20 codice campione' else 'Materiale campione '||r end,'prezzo_unitario',r,'quantita',1,'aliquota_iva',22)) from generate_series(1,10)r)
from generate_series(1,$3::integer)n`;
try {
  await db.exec(fixtureSchema);
  // Existing source index from 20281029236000_rate_fornitori.sql, not a new production index.
  await db.exec('create index rate_fornitori_fattura_idx on public.rate_fornitori(fattura_ricevuta_id) where fattura_ricevuta_id is not null');
  let started = performance.now();
  await db.query(insert,[COMPANY_A,'baseline',1000]);
  const baselineWriteMs = performance.now()-started;
  await db.exec('truncate public.fatture_ricevute cascade');
  const engineSql = await readFile(new URL('../supabase/search-engine/engine.sql',import.meta.url),'utf8');
  const sqlSha256 = createHash('sha256').update(engineSql).digest('hex');
  await db.exec(engineSql);
  started = performance.now();
  await db.query(insert,[COMPANY_A,'indexed',1000]);
  const indexedWriteMs = performance.now()-started;
  for(let n=1000;n<count;n+=1000) await db.query(insert,[COMPANY_A,`batch-${n}`,Math.min(1000,count-n)]);
  await db.query(`insert into public.fixture_receipt_balances(id,company_id,dovuto,pagato,residuo,stornata) select id,company_id,100,25,75,false from public.fatture_ricevute where company_id=$1`,[COMPANY_A]);
  await db.query(`insert into public.rate_fornitori(id,company_id,fattura_ricevuta_id,scadenza,importo,stato) select md5('due'||id::text)::uuid,company_id,id,'2026-12-20',75,'da_pagare' from public.fatture_ricevute where company_id=$1`,[COMPANY_A]);
  await db.exec('analyze public.fixture_receipt_balances; analyze public.rate_fornitori; analyze public.fatture_ricevute; analyze search_private.invoice_units;');
  const sizes=(await db.query(`select relname,pg_relation_size(oid)::bigint heap_bytes,pg_indexes_size(oid)::bigint index_bytes,pg_total_relation_size(oid)::bigint total_bytes from pg_class where relnamespace='search_private'::regnamespace and relkind='r' order by relname`)).rows;
  if(process.env.SEARCH_BENCH_PLAN_MODE==='force_custom_plan') await db.exec('set plan_cache_mode=force_custom_plan');
  await asSearchUser(db);
  const results=[];
  for(const [name,terms,filters] of [
    ['selective technical',['tubo','20x20'],[]],
    ['common lexical',['materiale'],[]],
    ['document filter',[],[{field:'anno',operator:':',value:'2026'}]],
    ['no match',['assentezzzz'],[]],
    ['numeric exact',['5'],[]],
    ['economic line filter',[],[{field:'prezzo',operator:'<',value:'5'}]],
    ['issue date filter',[],[{field:'data_emissione',operator:'>=',value:'2026-11-01'}]],
    ['residual filter',[],[{field:'residuo',operator:'>',value:'50'}]],
    ['partial payment filter',[],[{field:'pagamento',operator:':',value:'parziale'}]],
    ['due date filter',[],[{field:'data_scadenza',operator:':',value:'2026-12-20'}]],
  ]) {
    if(process.env.SEARCH_BENCH_ONLY && process.env.SEARCH_BENCH_ONLY !== name) continue;
    console.error('Measuring:',name);
    const query={version:1,raw:terms.join(' '),terms,filters,phrases:[],excluded:[],errors:[]};
    const sql='select public.search_invoice_documents($1,$2,$3::jsonb,25,0) result';
    const params=[COMPANY_A,'ricevute',JSON.stringify(query)];
    const timings=[];
    for(let i=0;i<samples;i++){started=performance.now();await db.query(sql,params);timings.push(performance.now()-started);console.error('Sample',i+1,'ms:',Math.round(timings[i]));}
    const plan=(await db.query('explain (analyze,buffers,format json) '+sql,params)).rows;
    results.push({name,samples,p50:percentile(timings,.5),p95:percentile(timings,.95),p99:percentile(timings,.99),plan});
  }
  const report={environment:'Local PostgreSQL WASM, single connection; synthetic, not a production SLA',sqlSha256,planCacheMode:process.env.SEARCH_BENCH_PLAN_MODE ?? 'auto',documents:count,sourceLines:count*10,financialFixtures:{balances:count,unpaidInstallments:count},
    write:{sampleDocuments:1000,baselineMs:baselineWriteMs,indexedMs:indexedWriteMs,ratio:indexedWriteMs/baselineWriteMs},sizes,queries:results};
  await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});
  await writeFile(new URL('../output/search-engine/benchmark.json',import.meta.url),JSON.stringify(report,null,2));
  console.log(JSON.stringify({...report,queries:results.map(({plan,...rest})=>rest)},null,2));
} finally { await db.close(); }
