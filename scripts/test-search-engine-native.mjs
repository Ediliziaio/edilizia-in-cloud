import {exerciseIdsMatrix} from './search-engine-ids-matrix.mjs';
import {createHash} from 'node:crypto';
import { searchRolloutVerificationSQL,searchTenantMarkersSQL,acknowledgeSearchTenantRecoverySQL } from './search-engine-rollout.mjs';
/** Multi-connection PostgreSQL test. Refuses every non-loopback target. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {fixtureSchema,COMPANY_A} from './search-engine-fixture.mjs';
const module=await import(process.env.SEARCH_PG_MODULE??'pg');
const {Client}=module.default??module;
const target=new URL(process.env.SEARCH_NATIVE_PG_URL??'postgres://postgres@127.0.0.1:58437/postgres');
if(!['127.0.0.1','localhost','[::1]'].includes(target.hostname))throw Error('Native tests require loopback PostgreSQL, never a remote database');
const config={host:target.hostname,port:Number(target.port||5432),user:decodeURIComponent(target.username||'postgres'),password:decodeURIComponent(target.password),database:'postgres'};
const name='eic_search_native_test';
const withIds=process.env.SEARCH_TEST_IDS==='1';
let performanceMigration,idsMatrix;
const owner=new Client(config);await owner.connect();
const clients=[];let checks=0;
const check=(condition,label)=>{assert.ok(condition,label);checks++;};
const id=n=>`00000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
const connect=async()=>{const c=new Client({...config,database:name});await c.connect();await c.query("set statement_timeout='5s';set lock_timeout='3s'");clients.push(c);return c;};
const run=async(c,sql)=>{await c.query('begin');try{await c.query(sql);await c.query('commit');}catch(e){await c.query('rollback');throw e;}};
const waitsForLock=async(reader,pid)=>{for(let i=0;i<100;i++){if((await reader.query('select wait_event_type from pg_stat_activity where pid=$1',[pid])).rows[0]?.wait_event_type==='Lock')return true;await new Promise(resolve=>setTimeout(resolve,5));}return false;};
try{
 await owner.query(`drop database if exists ${name} with(force)`);
 // The cluster is dedicated to this script. Never reuse an application database.
 const existing=(await owner.query("select datname from pg_database where datname not in('postgres','template0','template1')")).rows;
 if(existing.length)throw Error('Native cluster must contain no application databases');
 await owner.query('drop role if exists authenticated');await owner.query('drop role if exists anon');
 await owner.query(`create database ${name} template template0 encoding 'UTF8' lc_collate 'en_US.UTF-8' lc_ctype 'en_US.UTF-8' locale_provider icu icu_locale 'en-US'`);
 const a=await connect(),b=await connect(),reader=await connect();
 await a.query(fixtureSchema);
 const engine=await readFile(new URL('../supabase/search-engine/engine.sql',import.meta.url),'utf8');
 const migration=await readFile(new URL('../supabase/migrations/20290801090001_search_engine_invoice_documents.sql',import.meta.url),'utf8');
 check(migration.endsWith(engine.replace('-- LOCAL PROPOSAL ONLY. Not a migration; never run against production implicitly.','-- Production migration projection; source documents remain authoritative.')),'Migration body exactly matches the tested canonical engine');
 await run(a,migration);
 if(withIds){
  performanceMigration=await readFile(new URL('../supabase/migrations/20290801090002_search_engine_invoice_ids.sql',import.meta.url),'utf8');
  const aclSQL="select oid::regprocedure::text function,proacl::text acl,prosecdef from pg_proc where oid in('public.search_invoice_documents(uuid,text,jsonb,integer,integer)'::regprocedure,'search_private.search_broad_documents(uuid,text,jsonb,integer,integer,jsonb)'::regprocedure)order by oid";
  const beforeACL=(await a.query(aclSQL)).rows;await run(a,performanceMigration);assert.deepEqual((await a.query(aclSQL)).rows,beforeACL);checks++;
 }
 check((await a.query('show server_version')).rows[0].server_version.startsWith('17.'),'Native PostgreSQL major version matches live17');
 for(const fixture of JSON.parse(await readFile(new URL('../shared/search/fixtures.json',import.meta.url),'utf8'))){assert.deepEqual((await a.query('select search_private.tokens($1) t',[fixture.text??fixture.input])).rows[0].t,fixture.tokens??fixture.expected);checks++;}
 for(const n of [1,2])await a.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe)values($1,$2,$3,'2026-12-01','Demo supplier','ricevuta','[{"descrizione":"Original material"}]')`,[id(n),COMPANY_A,`N-${n}`]);
 await a.query(`insert into public.fattura_allegati(id,company_id,fattura_ricevuta_id,file_name)values($1,$2,$3,'Initial attachment')`,[id(3),COMPANY_A,id(1)]);
 const affected=(await a.query("select pg_get_functiondef('search_private.affected_documents(text,jsonb)'::regprocedure) definition")).rows[0].definition;
 await a.query(`create or replace function search_private.affected_documents(table_name text,row_data jsonb)returns table(source text,id uuid) language plpgsql stable security definer set search_path=''as $$begin raise exception 'test projection failure'using errcode='22000';end$$`);
 await a.query(`insert into public.fattura_allegati(id,company_id,fattura_ricevuta_id,file_name)values($1,$2,$3,'Survives projection failure')`,[id(4),COMPANY_A,id(1)]);
 check((await a.query('select count(*)::int n from public.fattura_allegati')).rows[0].n===2,'Source attachment insertion survives discovery failure');
 check((await a.query("select count(*)::int n from search_private.invoice_units where scope<>'original'")).rows[0].n===0,'Failed extension projection removes stale derived extras');
 check((await a.query("select error_code from search_private.index_errors where source='extensions:tenant'and company_id=$1",[COMPANY_A])).rows[0]?.error_code==='22000','Tenant retry marker stores SQLSTATE only');
 // Deliberate second fault: if derived cleanup itself cannot run, preserving
 // source/index atomicity takes precedence over pretending the import succeeded.
 await a.query("select search_private.index_extras('ricevute',$1,$2)",[id(1),COMPANY_A]);
 await a.query(`create function search_private.fixture_cleanup_failure()returns trigger language plpgsql as $$begin raise exception 'test cleanup failure'using errcode='22000';end$$;create trigger fixture_cleanup_failure before delete on search_private.invoice_units for each row execute function search_private.fixture_cleanup_failure()`);
 await assert.rejects(a.query(`insert into public.fattura_allegati(id,company_id,fattura_ricevuta_id,file_name)values($1,$2,$3,'Must roll back with failed cleanup')`,[id(5),COMPANY_A,id(1)]),error=>error.code==='22000');checks++;
 check((await a.query('select count(*)::int n from public.fattura_allegati')).rows[0].n===2,'A cleanup failure rolls back the source mutation rather than leave stale search text');
 await a.query('drop trigger fixture_cleanup_failure on search_private.invoice_units;drop function search_private.fixture_cleanup_failure()');
 await a.query(affected);
 const backfill=(await a.query("select search_private.backfill('ricevute',$1,null,100) result",[COMPANY_A])).rows[0].result;
 check(backfill.processed===2&&backfill.indexed===2&&backfill.failed===0,'Backfill reports processed,indexed,failed explicitly');
 check((await a.query('select count(*)::int n from search_private.index_errors')).rows[0].n===1,'Per-batch success does not silently clear a tenant-wide degradation marker');
 const marker=(await a.query(searchTenantMarkersSQL)).rows[0];
 for(const source of ['native','importate'])await a.query('select search_private.backfill($1,$2,null,100)',[source,COMPANY_A]);
 const newer=(await a.query("update search_private.index_errors set failed_at=failed_at+interval '1 second'where source='extensions:tenant'and company_id=$1 returning failed_at::text observed_at",[COMPANY_A])).rows[0];
 check((await a.query(acknowledgeSearchTenantRecoverySQL(marker.company_id,marker.observed_at))).rowCount===0,'An old recovery acknowledgement never clears a newer concurrent fault');
 await a.query(acknowledgeSearchTenantRecoverySQL(marker.company_id,newer.observed_at));
 check((await a.query('select count(*)::int n from search_private.index_errors')).rows[0].n===0,'Tenant recovery acknowledges only the observed marker after all sources rebuild');
 check((await a.query(searchRolloutVerificationSQL)).rows[0].verification.missing_documents===0,'Production verification SQL agrees with authoritative document coverage');
 const indexer=(await a.query("select pg_get_functiondef('search_private.index_invoice(text,uuid)'::regprocedure) definition")).rows[0].definition;
 await a.query(`create or replace function search_private.index_invoice(src text,doc uuid)returns void language plpgsql security definer set search_path=''as $$begin raise exception 'test index failure'using errcode='22000';end$$`);
 await a.query(`update public.fatture_ricevute set note='Authoritative note survives' where id=$1`,[id(1)]);
 check((await a.query('select note from public.fatture_ricevute where id=$1',[id(1)])).rows[0].note==='Authoritative note survives','Invoice update survives index failure');
 check((await a.query('select count(*)::int n from search_private.invoice_units where document_id=$1',[id(1)])).rows[0].n===0,'Index failure removes obsolete invoice units');
 await a.query(indexer);await a.query("select search_private.try_index_invoice('ricevute',$1)",[id(1)]);
 check((await a.query("select count(*)::int n from search_private.index_errors where source='ricevute'and document_id=$1",[id(1)])).rows[0].n===0,'Successful retry clears document error');
 const began=performance.now();
 await a.query('begin');await a.query(`update public.fatture_ricevute set note='Concurrent first'where id='${id(1)}'`);
 const second=run(b,`update public.fatture_ricevute set note='Concurrent final'where id='${id(1)}'`);
 check(await waitsForLock(reader,b.processID),'Second writer really waits on the first transaction lock');
 await a.query('commit');await second;
 check((await reader.query("select original from search_private.invoice_units where document_id=$1 and unit_key='header:note'",[id(1)])).rows[0]?.original==='Concurrent final','Concurrent updates keep the final authoritative text');
 for(const n of [10,11])await a.query(`insert into public.invoices(id,company_id,invoice_number,issue_date,client_company_name,status)values($1,$2,$3,'2026-12-01','Demo client','draft')`,[id(n),COMPANY_A,`I-${n}`]);
 for(const [n,parent]of[[12,10],[13,11]])await a.query(`insert into public.invoice_lines(id,invoice_id,description,sort_order)values($1,$2,$3,0)`,[id(n),id(parent),`Line ${n}`]);
 await a.query('begin');await a.query(`update public.invoice_lines set invoice_id='${id(11)}'where id='${id(12)}'`);
 const moving=run(b,`update public.invoice_lines set invoice_id='${id(10)}'where id='${id(13)}'`);
 check(await waitsForLock(reader,b.processID),'Opposite parent move really competes on ordered advisory locks');
 await a.query('commit');await moving;
 check((await reader.query("select count(*)::int n from search_private.invoice_units u join public.invoice_lines l on u.unit_key='import-line:'||l.id::text and u.document_id=l.invoice_id where u.source='importate'")).rows[0].n===2,'Opposite concurrent line moves complete without deadlocks or stale parents');
 const stale=(await reader.query("select count(*)::int n from search_private.invoice_units u where u.source='importate'and u.unit_key like'import-line:%'and not exists(select 1 from public.invoice_lines l where u.unit_key='import-line:'||l.id::text and u.document_id=l.invoice_id)")).rows[0].n;
 check(stale===0,'No orphan imported-line postings after competing moves');
 await a.query('begin');await a.query(`select search_private.backfill('ricevute','${COMPANY_A}',null,100)`);
 const deleting=run(b,`delete from public.fatture_ricevute where id='${id(2)}'`);
 check(await waitsForLock(reader,b.processID),'Delete really waits while the prior backfill holds its advisory lock');
 await a.query('commit');await deleting;
 check((await reader.query('select count(*)::int n from search_private.invoice_units where document_id=$1',[id(2)])).rows[0].n===0,'Concurrent delete beats prior backfill without resurrection');
 await a.query(`insert into public.invoices(id,company_id,invoice_number,issue_date,document_type,status)values($1,$2,'Proforma not an invoice','2026-12-01','proforma','draft')`,[id(20),COMPANY_A]);
 await a.query("select search_private.backfill('importate',$1,null,100)",[COMPANY_A]);
 check((await a.query('select count(*)::int n from search_private.invoice_units where document_id=$1',[id(20)])).rows[0].n===0,'Imported proforma never creates an invoice document unit during insert or backfill');
 const coverage=(await a.query(searchRolloutVerificationSQL)).rows[0].verification;
 check(Number(coverage.orphan_document_units)===0&&Number(coverage.missing_documents)===0,'Production readiness agrees with the proforma exclusion and live authoritative scope');
 if(withIds){idsMatrix=await exerciseIdsMatrix({exec:sql=>a.query(sql),query:(sql,args)=>a.query(sql,args)});checks+=idsMatrix.checks;}
 const before=(await a.query('select(select count(*)from public.fatture_ricevute)::int receipts,(select count(*)from public.invoices)::int emitted')).rows[0];
 await run(a,migration);
 if(withIds)await run(a,performanceMigration);
 const after=(await a.query('select(select count(*)from public.fatture_ricevute)::int receipts,(select count(*)from public.invoices)::int emitted')).rows[0];
 assert.deepEqual(after,before);checks++;
 await a.query(await readFile(new URL('../supabase/search-engine/rollback.sql',import.meta.url),'utf8'));
 assert.deepEqual((await a.query('select(select count(*)from public.fatture_ricevute)::int receipts,(select count(*)from public.invoices)::int emitted')).rows[0],before);checks++;
 const report={checks,sqlSha256:createHash('sha256').update(engine).digest('hex'),migrationSha256:createHash('sha256').update(migration).digest('hex'),migrationFile:'20290801090001_search_engine_invoice_documents.sql',environment:'Native PostgreSQL17.6 loopback dedicated cluster, three real connections',concurrencyMs:performance.now()-began,areas:['token parity','fail isolation before relation discovery','source-import preservation','safe rollback on cleanup fault','explicit backfill errors','concurrent same-document updates','opposite parent moves','backfill/delete race','reinstallation','derived-only rollback']};
 if(withIds)Object.assign(report,{performanceMigrationFile:'20290801090002_search_engine_invoice_ids.sql',performanceMigrationSha256:createHash('sha256').update(performanceMigration).digest('hex'),idsMatrix});
 await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});await writeFile(new URL(withIds?'../output/search-engine/native-ids-test-report.json':'../output/search-engine/native-test-report.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{
 for(const c of clients){await c.query('rollback').catch(()=>{});await c.end();}
 await owner.query(`drop database if exists ${name} with(force)`);await owner.end();
}
