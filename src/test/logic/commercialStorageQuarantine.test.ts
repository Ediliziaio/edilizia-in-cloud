import {beforeAll,beforeEach,afterEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`7b000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),THIRD=id(3),AA=id(4),BA=id(5),TA=id(6),MCA=id(7),SUPER=id(8);
const sql8=readFileSync('supabase/migrations/20290801123800_commercial_storage_access.sql','utf8');
const q=async(sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[]) => Object.values((await q(sql,args))[0])[0] as any;
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-resource-storage.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','supabase/migrations/20290801123700_commercial_conversion_scope.sql'];
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_storage_quarantine_'+Date.now();await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files)await db.exec(readFileSync(f,'utf8'));
 await q('INSERT INTO companies(id)VALUES($1),($2),($3)',[A,B,THIRD]);await q('INSERT INTO profiles(id,company_id)VALUES($1,$2),($3,$4),($5,$6),($7,$2),($8,$2)',[AA,A,BA,B,TA,THIRD,MCA,SUPER]);
 await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_admin'),($3,'company_admin'),($4,'company_staff'),($5,'super_admin')",[AA,BA,TA,MCA,SUPER]);
 await q("INSERT INTO multi_company_access(user_id,company_id,access_role,status)VALUES($1,$2,'company_admin','active')",[MCA,B]);await q('INSERT INTO staff_permissions(user_id,company_id)VALUES($1,$2)',[MCA,A]);
},60000);
beforeEach(async()=>db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false);BEGIN"));
afterEach(async()=>db.exec('ROLLBACK;RESET ROLE'));
afterAll(async()=>db?.close());
const quote=(n:number,company:string,path:string,extra:unknown=null)=>q('INSERT INTO quotes(id,company_id,pdf_storage_path,contratto_firmato)VALUES($1,$2,$3,$4)',[id(n),company,path,extra===null?null:JSON.stringify(extra)]);
const install=()=>db.exec(sql8);
const denied=async(path:string,bucket='quote-pdfs')=>{for(const actor of [AA,BA,MCA,SUPER])expect((await v('SELECT commercial_storage_service_decision($1,$2,$3)',[actor,bucket,path])).allowed).toBe(false)};
const readiness=async(company:string,actor:string)=>{await db.exec(`SELECT set_config('request.jwt.claim.sub','${actor}',false);SET ROLE authenticated`);try{return await v('SELECT commercial_storage_readiness($1)',[company])}finally{await db.exec('RESET ROLE')}};
async function capturedFailure(call:()=>Promise<unknown>){await db.exec('SAVEPOINT failure');let error:any;try{await call()}catch(e){error=e}await db.exec('ROLLBACK TO SAVEPOINT failure');expect(error?.code).toBe('42501');expect(error?.detail).toBeFalsy();}
for(const exists of [false,true])it(`quarantines generic cross-company references before any grant (object=${exists})`,async()=>{
 const path='common.pdf';await quote(10,A,path);await quote(11,B,path);await quote(12,THIRD,`${THIRD}/valid.pdf`);
 if(exists)await q("INSERT INTO storage.objects(bucket_id,name)VALUES('quote-pdfs',$1)",[path]);await install();
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE object_path=$1 AND source_type<>'__quarantine'",[path])).toBe(0);expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE object_path=$1 AND source_type='__quarantine'",[path])).toBe(1);
 expect(await v('SELECT count(DISTINCT company_id)::int FROM private.commercial_storage_backfill_issues')).toBe(2);await denied(path);expect((await readiness(A,AA)).ready).toBe(false);expect((await readiness(B,BA)).ready).toBe(false);expect((await readiness(THIRD,TA)).ready).toBe(true);
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_links WHERE origin_id=$1',[id(12)])).toBe(1);
 const before=await q("SELECT source_id FROM private.commercial_storage_links WHERE source_type='__quarantine'");await v("SELECT commercial_storage_backfill('quotes')");expect(await q("SELECT source_id FROM private.commercial_storage_links WHERE source_type='__quarantine'")).toEqual(before);await denied(path);
});
for(const exists of [false,true])it(`denies a single reference bearing another existing company prefix (object=${exists})`,async()=>{
 const path=`${B}/legacy.pdf`;await quote(10,A,path);if(exists)await q("INSERT INTO storage.objects(bucket_id,name)VALUES('quote-pdfs',$1)",[path]);await install();
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE source_type<>'__quarantine'")).toBe(0);expect(await v('SELECT count(DISTINCT company_id)::int FROM private.commercial_storage_backfill_issues')).toBe(2);await denied(path);expect((await readiness(B,BA)).ready).toBe(false);
});
it('censuses the second tenant beyond the initial 500-row batch before the first grant',async()=>{
 const path='outside-batch.pdf';await quote(10,A,path);await q("INSERT INTO quotes(id,company_id)SELECT ('7b000000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,$1 FROM generate_series(100,598)n",[A]);await quote(600,B,path);await install();
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_claims WHERE origin_id=$1',[id(600)])).toBe(1);expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE source_type<>'__quarantine'")).toBe(0);expect(await v('SELECT count(*)::int FROM private.commercial_storage_backfill_issues WHERE company_id=$1',[B])).toBe(1);await denied(path);expect((await readiness(B,BA)).ready).toBe(false);
});
it('quarantines every path of a conflicting row and marks all prior census origins',async()=>{
 await quote(10,A,'first.pdf');await quote(11,B,'second.pdf');await quote(12,THIRD,'first.pdf',{signed_pdf_path:'second.pdf'});await quote(13,A,`${A}/valid-after.pdf`);await install();
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE source_type='__quarantine'")).toBe(2);expect(await v('SELECT count(DISTINCT company_id)::int FROM private.commercial_storage_backfill_issues')).toBe(3);await denied('first.pdf');await denied('second.pdf');expect(await v('SELECT count(*)::int FROM private.commercial_storage_links WHERE origin_id=$1',[id(13)])).toBe(1);
});
it('includes expanded inputs even when the first parent is inconsistent',async()=>{
 await q('INSERT INTO computo_uploads(id,company_id,storage_path)VALUES($1,$2,$3)',[id(20),B,'input.csv']);await q('INSERT INTO preventivo_da_foto_runs(id,company_id,input_json)VALUES($1,$2,$3)',[id(21),B,JSON.stringify({image_storage_paths:['second-input.jpg']})]);
 await q('INSERT INTO quotes(id,company_id,pdf_storage_path,computo_upload_id,ai_pdf_run_id,source)VALUES($1,$2,$3,$4,$5,$6)',[id(10),A,'raw.pdf',id(20),id(21),`modulo:computo:${id(22)}`]);await install();
 for(const[bucket,path]of [['quote-pdfs','raw.pdf'],['computi','input.csv'],['documenti-smart','second-input.jpg']])await denied(path,bucket);
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE source_type='__quarantine'")).toBe(3);expect(await v('SELECT count(DISTINCT company_id)::int FROM private.commercial_storage_backfill_issues')).toBe(2);
});
it('censuses qualified Storage URLs on orders without registering new order grants',async()=>{
 await db.exec('ALTER TABLE orders ADD COLUMN contract_file_url text');
 await q('INSERT INTO orders(id,company_id,contract_file_url)VALUES($1,$2,$3)',[id(20),B,'https://synthetic.invalid/storage/v1/object/quote-pdfs/opaque.pdf']);await quote(10,A,'opaque.pdf');await install();
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_claims WHERE origin_table='orders' AND company_id=$1",[B])).toBe(1);
 expect(await v("SELECT count(*)::int FROM private.commercial_storage_links WHERE source_type<>'__quarantine'")).toBe(0);await denied('opaque.pdf');expect((await readiness(B,BA)).ready).toBe(false);
});
it('blocks cross-company staging and old incorrect staging for MCA actors',async()=>{
 await install();await db.exec(`SELECT set_config('request.jwt.claim.sub','${AA}',false);SET ROLE authenticated`);
 for(const type of ['personal_upload','company_catalog'])await capturedFailure(()=>v('SELECT commercial_storage_stage($1,$2,$3,$4,$5)',[A,'quote-pdfs',`${B}/legacy.pdf`,type,type==='personal_upload'?AA:A]));await db.exec('RESET ROLE');
 await q("INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,staged_until)VALUES('quote-pdfs',$1,$2,'personal_upload',$3,'__stage',$4,$3,now()+interval '1 hour')",[`${B}/legacy.pdf`,A,AA,id(30)]);await denied(`${B}/legacy.pdf`);
});
it('keeps strict metadata errors path-free and the claim registry private',async()=>{
 await quote(10,A,'shared.pdf');await quote(11,B,'shared.pdf');await install();
 await capturedFailure(()=>v("SELECT private.commercial_storage_register('quotes',(SELECT to_jsonb(x) FROM quotes x WHERE id=$1),true)",[id(10)]));
 expect(await v("SELECT relrowsecurity FROM pg_class WHERE oid='private.commercial_storage_claims'::regclass")).toBe(true);expect(await v("SELECT has_table_privilege('authenticated','private.commercial_storage_claims','SELECT')")).toBe(false);expect(await v("SELECT has_table_privilege('anon','private.commercial_storage_claims','SELECT')")).toBe(false);expect(await v("SELECT has_table_privilege('service_role','private.commercial_storage_claims','SELECT')")).toBe(true);
});
it('acquires policy locks before any registry, Storage policy, or census work',()=>{
 const acquisition=sql8.indexOf('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE');expect(acquisition).toBeGreaterThan(0);
 for(const marker of ['CREATE TABLE private.commercial_storage_links','CREATE POLICY commercial_storage_select','INSERT INTO private.commercial_storage_claims'])expect(acquisition).toBeLessThan(sql8.indexOf(marker));
 const lockBlock=sql8.slice(0,sql8.indexOf('END $policy_locks$;'));
 for(const table of ['quotes','computo_preventivo_drafts','bgn_progetti','signature_requests','whatsapp_quote_artifacts','objects'])expect(lockBlock).toContain(`'${table}'`);
 expect(lockBlock).toContain('ORDER BY n.nspname,c.relname');expect(lockBlock).not.toContain("'marketing_contacts'");expect(lockBlock).not.toContain("'email_inbox'");
});
it('locks every source before census and every census before bounded registration',()=>{
 expect(sql8.indexOf('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE')).toBeLessThan(sql8.indexOf('INSERT INTO private.commercial_storage_claims'));
 expect(sql8.indexOf('INSERT INTO private.commercial_storage_claims')).toBeLessThan(sql8.indexOf('PERFORM public.commercial_storage_backfill(t,NULL,500)'));
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('includes a concurrent writer committed before the source lock is granted',async()=>{
 const writer=await nativeFactory!();try{
  await quote(10,A,'concurrent.pdf');await writer.query('BEGIN');await writer.query('INSERT INTO quotes(id,company_id,pdf_storage_path)VALUES($1,$2,$3)',[id(11),B,'concurrent.pdf']);const pid=await v('SELECT pg_backend_pid()');const applying=install();
  let waiting=false;for(let i=0;i<100&&!waiting;i++){await new Promise(r=>setTimeout(r,10));waiting=(await writer.query("SELECT wait_event_type='Lock' waiting FROM pg_stat_activity WHERE pid=$1",[pid])).rows[0]?.waiting;}
  expect(waiting).toBe(true);await writer.query('COMMIT');await applying;
  expect(await v('SELECT count(DISTINCT company_id)::int FROM private.commercial_storage_claims WHERE object_path=$1',['concurrent.pdf'])).toBe(2);await denied('concurrent.pdf');
 }finally{await writer.query('ROLLBACK').catch(()=>{});await writer.end();}
},30000);

it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('fails at initial policy locks while a reader holds quotes, before building registries',async()=>{
 const reader=await nativeFactory!();try{
  await reader.query('BEGIN');await reader.query('SELECT count(*) FROM quotes');await db.exec("SET LOCAL lock_timeout='100ms';SAVEPOINT policy_lock");
  const start=performance.now();await expect(install()).rejects.toMatchObject({code:'55P03'});const elapsed=performance.now()-start;await db.exec('ROLLBACK TO SAVEPOINT policy_lock');
  expect(elapsed).toBeLessThan(2000);expect(await v("SELECT to_regclass('private.commercial_storage_links') IS NULL")).toBe(true);expect(await v("SELECT to_regclass('private.commercial_storage_claims') IS NULL")).toBe(true);
 }finally{await reader.query('ROLLBACK').catch(()=>{});await reader.end();}
},30000);
