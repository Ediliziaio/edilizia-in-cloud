import {commercialMigrationFiles} from '../helpers/commercialMigrationFiles';
import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {bookingAttribution,bookingAttributionForStorage} from '../../../supabase/functions/_shared/commercialBookingPolicy';
let db:any;
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-email-delivery.sql','src/test/fixtures/commercial-platform-email.sql','src/test/fixtures/commercial-resource-automation-fields.sql','src/test/fixtures/commercial-resource-storage.sql','src/test/fixtures/commercial-workflow-transitions.sql','src/test/fixtures/commercial-opportunity-read-models.sql','src/test/fixtures/commercial-email-billing.sql','src/test/fixtures/commercial-privileged-api.sql','src/test/fixtures/commercial-protected-contact-deletion.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql',...commercialMigrationFiles().map(x=>'supabase/migrations/'+x)];
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_full_stack_'+Date.now();await admin.query('CREATE DATABASE '+name);
  const client=new pg.Client({...options,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:async(s:string,a?:unknown[])=>{try{return await client.query(s,a)}catch(error){console.error((error as {where?:string}).where);throw error}},close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files){if(f.includes('20290801130000_'))await db.exec(readFileSync('src/test/fixtures/commercial-main-policy-contracts.sql','utf8'));if(f.includes('20290801150000_'))await db.exec(readFileSync('src/test/fixtures/commercial-main-current-contracts.sql','utf8'));await db.exec(readFileSync(f,'utf8'));}
},180000);
afterAll(async()=>db?.close());
it('compiles all fifty-one selected commercial migrations together with native opportunity, email, storage and automation contracts',async()=>{
 expect(files.filter(x=>x.startsWith('supabase/migrations/2029080'))).toHaveLength(51);
 const result=await db.query("SELECT to_regprocedure('private.commercial_flow_actor(uuid,uuid)') IS NOT NULL AND to_regprocedure('public.commercial_email_send_context(uuid,uuid,uuid)') IS NOT NULL AND to_regprocedure('public.commercial_document_service_decision(uuid,uuid,text,uuid,text)') IS NOT NULL AS ready");expect(result.rows[0].ready).toBe(true);
},15000);
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('measures DB-only availability and confirmation on the complete synthetic stack',async()=>{
 const engineSettings=(await db.query("SELECT current_setting('jit') AS jit,pg_jit_available() AS jit_available,current_setting('fsync') AS fsync")).rows[0];
 if(process.env.CI){console.info('commercial_benchmark_engine',JSON.stringify(engineSettings));expect(engineSettings.jit).toBe('off');}
 const id=(n:number)=>`60000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
 const company=id(1),admin=id(2),pipeline=id(3),stage=id(4),site=id(5),cal=id(6);
 await db.query('INSERT INTO companies(id)VALUES($1)',[company]);await db.query('INSERT INTO profiles(id,company_id)VALUES($1,$2)',[admin,company]);await db.query("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin')",[admin]);
 await db.query("INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$2,'Synthetic')",[pipeline,company]);await db.query("INSERT INTO marketing_pipeline_stages(id,company_id,pipeline_id,name)VALUES($1,$2,$3,'New')",[stage,company,pipeline]);await db.query('INSERT INTO sedi(id,company_id)VALUES($1,$2)',[site,company]);
 await db.query("INSERT INTO marketing_calendars(id,company_id,owner_id,created_by,name,booking_slug,duration_minutes)VALUES($1,$2,$3,$3,'Synthetic','synthetic-performance',30)",[cal,company,admin]);
 await db.query("INSERT INTO marketing_calendar_availability(calendar_id,day_of_week,is_enabled,start_time,end_time)SELECT $1,d,true,'09:00','24:00' FROM generate_series(0,6)d",[cal]);
 const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 let phase=0;
 const measure=async(fn:()=>Promise<unknown>,n=50)=>{const currentPhase=++phase,phaseStart=performance.now();const a:number[]=[] as any[];for(let i=0;i<n;i++){const start=performance.now();await fn();a.push(performance.now()-start);if(process.env.CI&&(i+1)%10===0)console.info('commercial_benchmark_progress',JSON.stringify({phase:currentPhase,samples:i+1,total:n,elapsed_ms:performance.now()-phaseStart}));}return{samples:n,p50_ms:[...a].sort((x,y)=>x-y)[Math.floor(n*.5)],p95_ms:[...a].sort((x,y)=>x-y)[Math.ceil(n*.95)-1],max_ms:Math.max(...a)}};
 await db.exec('SET ROLE service_role');const before=await measure(()=>db.query('select calendar_booking_slots($1,$2,NULL)',[cal,date]));await db.exec('RESET ROLE');
 await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_self_booking',true),($1,'crm_public_calendars',true),($1,'crm_advanced_access',true)",[company]);
 await db.query('UPDATE marketing_calendars SET booking_pipeline_id=$2,booking_stage_id=$3,booking_sede_id=$4,booking_settings=$5 WHERE id=$1',[cal,pipeline,stage,site,JSON.stringify({version:1,published:true,external_busy_policy:'internal',privacy:{required:true,text:'Synthetic fixture only',version:'1'}})]);
 await db.exec('SET ROLE service_role');const after=await measure(()=>db.query('select calendar_booking_slots($1,$2,NULL)',[cal,date]));let index=0;
 const confirmation=await measure(async()=>{const n=index++;const d=new Date(Date.now()+(7+Math.floor(n/10))*86400000).toISOString().slice(0,10);const time=`${String(9+Math.floor(n%10/2)).padStart(2,'0')}:${n%2?'30':'00'}`;await db.query("select commercial_create_booking($1,$2,$3,$4,$5,$6,'{\"accepted\":true,\"version\":\"1\"}','{}','{}',$7,'encrypted-fixture-only')",[cal,'synthetic-performance-key-'+n,'a'.repeat(64),d,time,JSON.stringify({first_name:'Fixture',email:`synthetic${n}@example.invalid`}),n.toString(16).padStart(64,'0')]);});
 const occupied=await measure(()=>db.query('select calendar_booking_slots($1,$2,NULL)',[cal,date]));const count=await db.query('select count(*)::int AS n from appointments where company_id=$1',[company]);expect(count.rows[0].n).toBe(50);
 const report={engine:'PostgreSQL17 loopback',scope:'DB-only synthetic fixture; no browser/network/provider latency; engine settings are recorded explicitly',engine_settings:engineSettings,baseline_legacy_configuration:before,advanced_empty:after,advanced_50_bookings:occupied,confirmation,targets:{availability_p95_ms:1000,confirmation_p95_ms:2000},measured_under_parallel_build:false};mkdirSync('work/commercial-access',{recursive:true});writeFileSync('work/commercial-access/performance-native.json',JSON.stringify(report,null as null,2));
 expect(Number.isFinite(confirmation.p95_ms)).toBe(true);
// Keep all 200 measurements on variable CI runners; this is a harness budget,
// independent of the recorded per-query latency targets.
},300000);
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('keeps the native Google attribution trigger operational without creating a conversion lacking booking consent',async()=>{
 const company='60000000-0000-4000-a000-000000000001',calendar='60000000-0000-4000-a000-000000000006';
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
 await db.query("UPDATE marketing_contacts SET google_campaign_id='fixture-campaign',gclid='fixture-click' WHERE company_id=$1 AND email='synthetic0@example.invalid'",[company]);
 await db.exec('SET ROLE service_role');const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 await db.query("SELECT commercial_create_booking($1,'synthetic-google-trigger-key',$2,$3,'16:00',$4,'{\"accepted\":true,\"version\":\"1\"}','{}','{}',$5,'encrypted-fixture-only')",[calendar,'b'.repeat(64),date,JSON.stringify({first_name:'Fixture',email:'synthetic0@example.invalid'}),'c'.repeat(64)]);
 const result=await db.query('SELECT count(*)::int n FROM google_ads_offline_conversion_events WHERE company_id=$1',[company]);expect(result.rows[0].n).toBe(0);
 const appointments=await db.query('SELECT count(*)::int n FROM appointments WHERE company_id=$1',[company]);expect(appointments.rows[0].n).toBe(51);
},15000);
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('enqueues consented conversions from the booking request once, using stable native operation IDs',async()=>{
 const company='60000000-0000-4000-a000-000000000001',calendar='60000000-0000-4000-a000-000000000006';
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
 await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_attribution',true)",[company]);
 await db.query("UPDATE marketing_calendars SET booking_settings=booking_settings||'{\"attribution_enabled\":true}' WHERE id=$1",[calendar]);
 await db.exec('SET ROLE service_role');const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const sql="SELECT commercial_create_booking($1,'synthetic-consented-conversion-key',$2,$3,'17:00',$4,'{\"accepted\":true,\"version\":\"1\"}','{}',$5,$6,'encrypted-fixture-only')";
 const args=[calendar,'d'.repeat(64),date,JSON.stringify({first_name:'Fixture',email:'synthetic0@example.invalid'}),JSON.stringify({consent:true,gclid:'fixture-new-click',utm_source:'facebook',meta_campaign_id:'fixture-new-campaign'}),'e'.repeat(64)];
 await db.query(sql,args);await db.query(sql,args);
 for(const table of ['meta_crm_conversion_events','google_ads_offline_conversion_events']){
  const result=await db.query('SELECT event_id FROM '+table+' WHERE company_id=$1',[company]);expect(result.rows).toHaveLength(1);expect(result.rows[0].event_id).toMatch(/^commercial-booking:.*:Schedule$/);
 }
},15000);
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('stores the first consented fbclid-only attribution and enqueues one Meta event across retries',async()=>{
 const company='60000000-0000-4000-a000-000000000001',calendar='60000000-0000-4000-a000-000000000006';
 await db.exec('RESET ROLE;SET ROLE service_role');const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const attribution=bookingAttribution({consent:true,fbclid:'Synthetic_CaseSensitive_Click'},true);
 const sql="SELECT commercial_create_booking($1,'synthetic-meta-click-only',$2,$3,'18:00',$4,'{\"accepted\":true,\"version\":\"1\"}','{}',$5,$6,'encrypted-fixture-only') AS result";
 const args=[calendar,'f'.repeat(64),date,JSON.stringify({first_name:'Fixture',email:'synthetic-click@example.invalid'}),JSON.stringify(bookingAttributionForStorage(attribution,1000)),'9'.repeat(64)];
 const first=(await db.query(sql,args)).rows[0].result;args[4]=JSON.stringify(bookingAttributionForStorage(attribution,2000));
 const retry=(await db.query(sql,args)).rows[0].result;expect(retry.duplicate).toBe(true);expect(retry.id).toBe(first.id);
 const stored=await db.query('SELECT attribution FROM private.commercial_booking_requests WHERE appointment_id=$1',[first.id]);
 expect(stored.rows[0].attribution).toMatchObject({fbclid:'Synthetic_CaseSensitive_Click',fbc:'fb.1.1000.Synthetic_CaseSensitive_Click'});
 const events=await db.query('SELECT event_id FROM meta_crm_conversion_events WHERE company_id=$1 AND event_id=$2',[company,`commercial-booking:${first.id}:Schedule`]);expect(events.rows).toHaveLength(1);
},15000);
it('enforces calendar and branding feature switches on writes without declassifying existing private resources',async()=>{
 const company='61000000-0000-4000-a000-000000000001',admin='61000000-0000-4000-a000-000000000002',staff='61000000-0000-4000-a000-000000000003',cal='61000000-0000-4000-a000-000000000004';
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");await db.query('INSERT INTO companies(id)VALUES($1)',[company]);await db.query('INSERT INTO profiles(id,company_id)VALUES($1,$3),($2,$3)',[admin,staff,company]);await db.query("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_staff')",[admin,staff]);await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",[company]);await db.query("INSERT INTO marketing_calendars(id,company_id,owner_id,created_by,name)VALUES($1,$2,$3,$3,'Fixture')",[cal,company,admin]);
 await db.exec(`SELECT set_config('request.jwt.claim.sub','${admin}',false);SET ROLE authenticated`);
 await expect(db.query("SELECT commercial_save_resource_access($1,'calendar',$2,'{\"mode\":\"admin\"}')",[company,cal])).rejects.toThrow(/Private calendar configuration/);
 await db.exec('RESET ROLE');await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_private_calendars',true)",[company]);await db.exec('SET ROLE authenticated');await db.query("SELECT commercial_save_resource_access($1,'calendar',$2,'{\"mode\":\"admin\"}')",[company,cal]);await db.exec('RESET ROLE');await db.query("UPDATE company_feature_overrides SET is_enabled=false WHERE company_id=$1 AND feature_key='crm_private_calendars'",[company]);await db.exec(`SELECT set_config('request.jwt.claim.sub','${staff}',false);SET ROLE authenticated`);expect((await db.query("SELECT commercial_can_access($1,'calendar',$2,'view') AS allowed",[company,cal])).rows[0].allowed).toBe(false);
 await db.exec('RESET ROLE');await expect(db.query('UPDATE marketing_calendars SET booking_settings=$2 WHERE id=$1',[cal,JSON.stringify({version:1,branding:{logo_url:'https://fixture.invalid/logo.png'}})])).rejects.toThrow(/Advanced booking branding/);
 await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_booking_branding',true)",[company]);await db.query('UPDATE marketing_calendars SET booking_settings=$2 WHERE id=$1',[cal,JSON.stringify({version:1,branding:{logo_url:'https://fixture.invalid/logo.png'}})]);
},15000);
it('advances the revocation epoch for advanced calendar visibility and tenant/global feature changes',async()=>{
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
 const company='61000000-0000-4000-a000-000000000001',cal='61000000-0000-4000-a000-000000000004';
 const revision=async()=>Number((await db.query('SELECT revision FROM commercial_access_revisions WHERE company_id=$1',[company])).rows[0].revision);
 const a=await revision();await db.query("UPDATE marketing_calendars SET booking_settings=booking_settings||'{\"max_advance_days\":59}'::jsonb WHERE id=$1",[cal]);expect(await revision()).toBeGreaterThan(a);
 const b=await revision();await db.query("UPDATE company_feature_overrides SET is_enabled=false WHERE company_id=$1 AND feature_key='crm_advanced_access'",[company]);expect(await revision()).toBeGreaterThan(b);
 const c=await revision();await db.query("UPDATE platform_feature_flags SET default_value=true WHERE key='crm_booking_branding'");expect(await revision()).toBeGreaterThan(c);
},15000);
