import {beforeAll,beforeEach,afterEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any;
const id=(n:number)=>`78000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),CLEAN=id(2),ADMIN=id(3),CLEANADMIN=id(4),INPUT=id(9),BAD=id(10),UNAVAILABLE=id(11),GOOD=id(12),DRAFT=id(20),PROJECT=id(21),UPLOAD=id(22);
const q=async(sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[]) => Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${who}',false);SET ROLE authenticated`);
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-resource-storage.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','supabase/migrations/20290801123700_commercial_conversion_scope.sql'];
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_storage_backfill_'+Date.now();await admin.query('CREATE DATABASE '+name);
  const client=new pg.Client({...options,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const file of files)await db.exec(readFileSync(file,'utf8'));
 await q('INSERT INTO companies(id)VALUES($1),($2)',[C,CLEAN]);await q('INSERT INTO profiles(id,company_id)VALUES($1,$2),($3,$4)',[ADMIN,C,CLEANADMIN,CLEAN]);await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_admin')",[ADMIN,CLEANADMIN]);
 // Historical fixtures precede migration 8: inconsistent input, missing module row/table.
 await q('INSERT INTO computo_uploads(id,company_id,storage_path)VALUES($1,$2,$3)',[UPLOAD,CLEAN,null]);
 await q('INSERT INTO quotes(id,company_id,computo_upload_id)VALUES($1,$2,$3)',[INPUT,C,UPLOAD]);
 await q("INSERT INTO quotes(id,company_id,source,pdf_storage_path)VALUES($1,$2,$3,'orphan-computo.pdf'),($4,$2,$5,'orphan-rst.pdf'),($6,$7,NULL,'valid-after-orphans.pdf')",[BAD,C,`modulo:computo:${DRAFT}`,UNAVAILABLE,`modulo:rst:${PROJECT}`,GOOD,CLEAN]);
 await db.exec(readFileSync('supabase/migrations/20290801123800_commercial_storage_access.sql','utf8'));
},60000);
beforeEach(async()=>db.exec('BEGIN'));
afterEach(async()=>db.exec('ROLLBACK;RESET ROLE'));
afterAll(async()=>db?.close());
it('installs over historical orphans, records minimal deferrals, and processes the following valid row',async()=>{
 expect(await q('SELECT origin_table,origin_id,company_id,reason,attempts FROM private.commercial_storage_backfill_issues ORDER BY origin_id')).toEqual([
  {origin_table:'quotes',origin_id:INPUT,company_id:C,reason:'input_parent_mismatch',attempts:1},
  {origin_table:'quotes',origin_id:BAD,company_id:C,reason:'module_parent_mismatch',attempts:1},
  {origin_table:'quotes',origin_id:UNAVAILABLE,company_id:C,reason:'module_parent_unavailable',attempts:1},
 ]);
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_links WHERE origin_id=ANY($1)',[[INPUT,BAD,UNAVAILABLE]])).toBe(0);
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_links WHERE origin_id=$1',[GOOD])).toBe(1);
});
it('reports company-local readiness false for deferred rows and true for the unaffected company',async()=>{
 await actor(ADMIN);const bad=await v('SELECT commercial_storage_readiness($1)',[C]);expect(bad).toMatchObject({ready:false,deferred_metadata_rows:3});expect(bad.sources.find((s:any)=>s.table==='quotes').deferred_rows).toBe(3);
 await actor(CLEANADMIN);expect(await v('SELECT commercial_storage_readiness($1)',[CLEAN])).toMatchObject({ready:true,deferred_metadata_rows:0});
});
it('makes deferred attempts visible and advances the backfill cursor through both invalid and valid rows',async()=>{
 const result=await v("SELECT commercial_storage_backfill('quotes',NULL,4)");expect(result).toMatchObject({processed:4,linked:1,deferred:3,last_id:GOOD,done:false});
 expect(await v('SELECT min(attempts)::int FROM private.commercial_storage_backfill_issues')).toBe(2);
 expect(await v("SELECT commercial_storage_backfill('quotes',$1,3)",[result.last_id])).toMatchObject({processed:0,deferred:0,done:true});
});
it('clears only successfully reprocessed issues after synthetic parents become valid',async()=>{
 await q("INSERT INTO computo_preventivo_drafts(id,company_id,payload)VALUES($1,$2,'{}')",[DRAFT,C]);
 expect(await v("SELECT commercial_storage_backfill('quotes')")).toMatchObject({deferred:2});
 expect(await q('SELECT origin_id FROM private.commercial_storage_backfill_issues ORDER BY origin_id')).toEqual([{origin_id:INPUT},{origin_id:UNAVAILABLE}]);
 await q('UPDATE computo_uploads SET company_id=$1 WHERE id=$2',[C,UPLOAD]);
 await db.exec('CREATE TABLE public.rst_progetti(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id))');await q('INSERT INTO rst_progetti VALUES($1,$2)',[PROJECT,C]);
 expect(await v("SELECT commercial_storage_backfill('quotes')")).toMatchObject({deferred:0});expect(await v('SELECT count(*)::int FROM private.commercial_storage_backfill_issues')).toBe(0);
 await actor(ADMIN);expect(await v('SELECT commercial_storage_readiness($1)',[C])).toMatchObject({ready:true,deferred_metadata_rows:0});
});
it('keeps new inconsistent metadata writes strict and does not create issue records for them',async()=>{
 await db.exec('SAVEPOINT new_write');await expect(q("INSERT INTO quotes(id,company_id,source,pdf_storage_path)VALUES($1,$2,$3,'new-invalid.pdf')",[id(30),C,`modulo:computo:${id(31)}`])).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO SAVEPOINT new_write');
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_backfill_issues')).toBe(3);expect(await v('SELECT count(*)::int FROM quotes WHERE id=$1',[id(30)])).toBe(0);
});
it('grants no runtime object access through a deferred orphan',async()=>{
 await q("INSERT INTO storage.objects(bucket_id,name)VALUES('quote-pdfs','orphan-computo.pdf')");await actor(ADMIN);
 expect(await q("SELECT name FROM storage.objects WHERE name='orphan-computo.pdf'")).toEqual([]);
});
it('keeps the issue registry RLS enabled and inaccessible to browser roles',async()=>{
 expect(await v("SELECT relrowsecurity FROM pg_class WHERE oid='private.commercial_storage_backfill_issues'::regclass")).toBe(true);
 expect(await v("SELECT has_table_privilege('service_role','private.commercial_storage_backfill_issues','SELECT')")).toBe(true);
 await actor(ADMIN);await expect(q('SELECT * FROM private.commercial_storage_backfill_issues')).rejects.toMatchObject({code:'42501'});
});
for(const [code,message] of [['22023','Synthetic unexpected SQL failure'],['22023','Storage module parent mismatch'],['42501','Synthetic unrelated permission denial']])it(`propagates unexpected ${code}: ${message}`,async()=>{
 await db.exec(`CREATE FUNCTION private.fixture_storage_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION '${message}' USING ERRCODE='${code}';END$$;CREATE TRIGGER fixture_storage_failure BEFORE INSERT ON private.commercial_storage_links FOR EACH ROW EXECUTE FUNCTION private.fixture_storage_failure()`);
 await db.exec('SAVEPOINT unexpected');await expect(v("SELECT commercial_storage_backfill('quotes')")).rejects.toMatchObject({code});await db.exec('ROLLBACK TO SAVEPOINT unexpected');
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_backfill_issues')).toBe(3);expect(await v('SELECT max(attempts)::int FROM private.commercial_storage_backfill_issues')).toBe(1);
});

it('rolls back every link from a deferred row before recording its issue',async()=>{
 await q('DELETE FROM private.commercial_storage_links WHERE origin_id=$1',[GOOD]);
 await db.exec(`CREATE FUNCTION private.fixture_late_storage_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Storage input parent unavailable' USING ERRCODE='42501';END$$;CREATE TRIGGER fixture_late_storage_failure AFTER INSERT ON private.commercial_storage_links FOR EACH ROW EXECUTE FUNCTION private.fixture_late_storage_failure()`);
 expect(await v("SELECT commercial_storage_backfill('quotes')")).toMatchObject({processed:4,linked:0,deferred:4});
 expect(await v('SELECT count(*)::int FROM private.commercial_storage_links WHERE origin_id=$1',[GOOD])).toBe(0);
 expect(await q('SELECT reason FROM private.commercial_storage_backfill_issues WHERE origin_id=$1',[GOOD])).toEqual([{reason:'input_parent_unavailable'}]);
});
