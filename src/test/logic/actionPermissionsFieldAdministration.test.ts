import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
  AUTH_ADMIN,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import { authorizationLegacyTriggerFixture } from "../fixtures/authorizationLegacyTrigger";
import {
  authorizationFieldFixture,
  authorizationFieldReadFixture,
  authorizationFieldLegacyPhaseReaderFixture,
  authorizationFieldLegacyQuantityReaderFixture,
  authorizationFieldLegacyRoleReaderFixture,
} from "../fixtures/authorizationField";
import { authorizationFieldStateFixture } from "../fixtures/authorizationFieldState";
import { authorizationFieldReportFixture } from "../fixtures/authorizationFieldReports";
import {
  authorizationFieldRollupFenceFixture,
} from "../fixtures/authorizationFieldRollup";
import { authorizationFieldSitesFixture } from "../fixtures/authorizationFieldSites";

const O = "af190000-0000-4000-8000-000000000001",
  O2 = "af190000-0000-4000-8000-000000000002",
  OB = "af190000-0000-4000-8000-000000000003",
  F = "af190000-0000-4000-8000-000000000004",
  E = "af190000-0000-4000-8000-000000000005",
  SUB = "af190000-0000-4000-8000-000000000006";
interface Db { exec(sql: string): Promise<unknown>; query<T extends Record<string, unknown>>(sql: string,args?:unknown[]):Promise<{rows:T[]}>; close():Promise<void> }
interface Client { connect():Promise<void>; end():Promise<void>; query(sql:string,args?:unknown[]):Promise<{rows:Record<string,unknown>[]}> }
let db:Db,control:Client|undefined;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(sql:string,args:unknown[]=[],code="42501")=>{await db.exec("SAVEPOINT expected_denial");try{await expect(q(sql,args)).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO expected_denial;RELEASE expected_denial");}};
const actions=Array.from({length:8},(_,n)=>`trasversale.5.${n+1}`);
const path=(phase=F,order=O,company=A)=>`${company}/${order}/fasi/${phase}/1700000000000_native.jpg`;
beforeAll(async()=>{
 if(process.env.EIC_AUTH_FIELD_ADMIN_PG==="1"){
  if(process.env.EIC_AUTH_LOCAL_TEST!=="1")throw Error("Only the isolated local cluster is accepted");
  const{Client:PgClient}=createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg"))as{Client:new(config:object)=>Client};
  const config={host:"127.0.0.1",port:Number(process.env.EIC_AUTH_ORDERS_PG_PORT??6556),user:"postgres",connectionTimeoutMillis:3000};
  control=new PgClient({...config,database:"postgres"});await control.connect();
  expect(Object.values((await control.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
  await control.query("CREATE DATABASE authorization_field_administration_fixture");
  const client=new PgClient({...config,database:"authorization_field_administration_fixture"});await client.connect();
  db={exec:sql=>client.query(sql),query:async<T extends Record<string,unknown>>(sql:string,args?:unknown[])=>await client.query(sql,args)as{rows:T[]},close:()=>client.end()};
 }else db=new PGlite();
  await db.exec(
    authorizationDatabaseFixture() +
      authorizationLocationsFixture +
      authorizationFieldFixture +
      authorizationFieldReadFixture +
      authorizationLegacyTriggerFixture() +
      authorizationFieldLegacyPhaseReaderFixture +
      authorizationFieldLegacyQuantityReaderFixture +
      authorizationFieldLegacyRoleReaderFixture +
      authorizationFieldStateFixture +
      authorizationFieldReportFixture +
      authorizationFieldRollupFenceFixture +
      authorizationFieldSitesFixture,
  );
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["030000", "delegation"],
    ["040000", "resource_bindings"],
    ["050000", "field_scopes"],
    ["060000", "preserve_inherited"],
    ["070000", "field_reads"],
    ["080000", "field_children"],
    ["090000", "field_assignment_batch"],
    ["100000", "field_progress_reads"],
    ["110000", "field_progress_children"],
    ["120000", "field_existing_phase_rpc"],
    ["130000", "field_existing_quantities_rpc"],
    ["140000", "field_existing_role_rpc"],
    ["150000", "field_raw_reads"],
    ["160000", "field_state_commands"],
    ["170000", "field_report_scope"],
    ["180000", "field_progress_rollup"],
    ["190000", "field_sites"],
    ["200000", "field_existing_sites"],
    ["210000", "field_report_preflight"],
    ["220000", "field_site_headers"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290809${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q(
    "INSERT INTO orders(id,company_id,order_code,description,status,indirizzo_lavori,work_lat,work_lng) VALUES($1,$4,'10','Assigned operational title','in_corso','Site address',45,9),($2,$4,'2','Other site','in_corso',NULL,NULL,NULL),($3,$5,'B','Other company','in_corso',NULL,NULL,NULL)",
    [O, O2, OB, A, B],
  );
  await q(
    "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
    [F, A, O],
  );
  await q("INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)", [
    E,
    A,
    U,
  ]);
  await q(
    "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
    [O, E, F],
  );
  await q(
    "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
    [A, O, U],
  );
  await q(
    "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,true,true),($2,true,true)",
    [A, B],
  );
  await db.exec(readFileSync("supabase/migrations/20290809230000_action_permissions_field_mutation_fence.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810010000_action_permissions_field_atomic_photos.sql","utf8"));
  await db.exec(`CREATE SCHEMA storage;CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,UNIQUE(bucket_id,name));
   ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
   GRANT USAGE ON SCHEMA storage TO authenticated;
   CREATE POLICY native_storage_tenant ON storage.objects FOR ALL TO authenticated USING(bucket_id='campo-rapportini' AND split_part(name,'/',1)=public.get_my_company_id()::text) WITH CHECK(bucket_id='campo-rapportini' AND split_part(name,'/',1)=public.get_my_company_id()::text);`);
  const nativeStorage=readFileSync("supabase/migrations/20290801123800_commercial_storage_access.sql","utf8");
  await db.exec(nativeStorage.match(/CREATE FUNCTION private\.commercial_storage_uuid\([\s\S]*?\$\$;/)![0]);
  await db.exec(readFileSync("supabase/migrations/20290810169000_action_permissions_field_administration_and_photos.sql","utf8"));
  await q("UPDATE staff_permissions SET must_change_password=false,can_view_orders=false,can_edit_orders=false WHERE user_id=$1",[U]);
  await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY($1)",[actions]);
  await q("INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",[SUB,A,O]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)",[U]);
},60000);
afterAll(async()=>{await db?.close();if(control){await control.query("DROP DATABASE IF EXISTS authorization_field_administration_fixture");await control.end();}});
const save=async(rules:Record<string,"allow"|"deny"|"inherit">)=>{
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 return val("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"assigned"}])))]);
};
it("keeps metadata administration assigned-only and rejects implicit delegation or wider scope",run(async()=>{
 await actor(AUTH_ADMIN);
 await rejected("SELECT public.authorization_save_delegation($1,$2,0,$3,NULL,true,'company','branch','{}')",[A,U,actions],"22023");
 await rejected("SELECT public.authorization_save_user($1,$2,0,'{}',$3)",[A,U,JSON.stringify({"trasversale.5.2":{decision:"allow",scope:"company"}})],"22023");
 await db.exec("RESET ROLE");
 expect((await q("SELECT scope_options,delegable FROM private.authorization_actions WHERE action_id=ANY($1)",[actions])).rows).toEqual(actions.map(()=>({scope_options:["assigned"],delegable:false})));
}));
it("confers all eight controls through the actual administration API without granting a role or assignment",run(async()=>{
 const before=await val("SELECT to_jsonb(p)-ARRAY['action_permissions','action_permissions_revision','updated_at'] FROM staff_permissions p WHERE user_id=$1",[U]);
 expect(await save(Object.fromEntries(actions.map(id=>[id,"allow"as const])))).toMatchObject({changed:true});
 await actor();expect(await val("SELECT public.authorization_field_phases($1)",[O])).toEqual([expect.objectContaining({id:F})]);
 await db.exec("RESET ROLE");expect(await val("SELECT to_jsonb(p)-ARRAY['action_permissions','action_permissions_revision','updated_at'] FROM staff_permissions p WHERE user_id=$1",[U])).toEqual(before);
 expect(await val("SELECT role FROM user_roles WHERE user_id=$1",[U])).toBe("employee");
 expect(await val("SELECT is_capocantiere FROM order_campo_assignments WHERE user_id=$1",[U])).toBe(false);
}));
it("denies Storage before upload and changed photo metadata while preserving an unchanged photo list and native state",run(async()=>{
 await save({"trasversale.5.6":"deny"});await actor();
 await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 await rejected("UPDATE order_work_phases SET foto_urls='[\"forged\"]' WHERE id=$1",[F]);
 await q("UPDATE order_work_phases SET foto_urls=foto_urls,status='in_corso' WHERE id=$1",[F]);
 expect(await val("SELECT public.authorization_field_state_command('phase',$1,true)",[F])).toMatchObject({complete:true});
 await rejected("SELECT public.authorization_field_photo_command($1,'{forged}','{}')",[F]);
 await db.exec("RESET ROLE");expect(await val("SELECT count(*)::int FROM storage.objects")).toBe(0);
 expect(await val("SELECT foto_urls FROM order_work_phases WHERE id=$1",[F])).toEqual([]);
}));
it("allows only actual assigned photos through native RLS and verifies the pre-upload explanation",run(async()=>{
 await save({"trasversale.5.6":"allow"});await actor();
 expect(await val("SELECT public.authorization_field_photo_permissions($1,$2)",[A,[F,SUB]])).toMatchObject({actor:U,company:A,phases:[{id:F,allowed:true},{id:SUB,allowed:false}]});
 await q("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 expect(await val("SELECT public.authorization_field_photo_command($1,$2,'{}')",[F,[path()]])).toMatchObject({added:1,photo_count:1});
 for(const forbidden of[path(SUB),path(F,O2),path(F,O,B),path().replace("1700000000000_native.jpg","invalid.exe")])await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[forbidden]);
 await db.exec("RESET ROLE");expect(await val("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",[U])).toBe(false);
}));
it("retains every inherited photo and native Storage decision, including old paths",run(async()=>{
 await actor();
 await q("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[`${A}/${O}/fasi/old/unrecognized.jpg`]);
 expect(await val("SELECT public.authorization_field_photo_command($1,'{native}','{}')",[F])).toMatchObject({added:1});
}));
it("rechecks assignment revocation instead of trusting an old materialized access row",run(async()=>{
 await save({"trasversale.5.6":"allow"});await db.exec("RESET ROLE");
 await q("DELETE FROM order_employees WHERE order_id=$1",[O]);await actor();
 await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 await rejected("SELECT public.authorization_field_photo_command($1,'{new}','{}')",[F]);
}));
it("applies a field photo denial to an operator who also has full office editing",run(async()=>{
 await db.exec("RESET ROLE");await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);
 await q("UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true WHERE user_id=$1",[U]);
 await save({"trasversale.5.6":"deny"});await actor();
 expect(await val("SELECT public.authorization_field_photo_permissions($1,$2)",[A,[F]])).toMatchObject({phases:[{id:F,allowed:false}]});
 await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 await rejected("SELECT public.authorization_field_photo_command($1,'{changed}','{}')",[F]);
 // Report documents use a different native path, outside this field-photo action.
 await q("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[`${A}/${O}/rapportini/native.jpg`]);
}));
it("cannot override the earlier native source rejection with a positive field photo grant",run(async()=>{
 await save({"trasversale.5.6":"allow"});await db.exec("RESET ROLE");
 await db.exec(`CREATE POLICY native_storage_source ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING(public.authorization_test_source_visible(split_part(name,'/',1)::uuid)) WITH CHECK(public.authorization_test_source_visible(split_part(name,'/',1)::uuid));`);
 await q("UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",[A]);await actor();
 expect(await val("SELECT public.authorization_field_photo_permissions($1,$2)",[A,[F]])).toMatchObject({phases:[{id:F,allowed:false}]});
 await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 await rejected("SELECT public.authorization_field_photo_command($1,'{changed}','{}')",[F]);
}));
it("closes update/upsert and deletion after a photo denial without touching other data",run(async()=>{
 await actor();await q("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[path()]);
 await save({"trasversale.5.6":"deny"});await actor();
 expect((await q("UPDATE storage.objects SET name=name WHERE name=$1 RETURNING id",[path()])).rows).toEqual([]);
 expect((await q("DELETE FROM storage.objects WHERE name=$1 RETURNING id",[path()])).rows).toEqual([]);
}));
it("requires native coordination before a whole-order command and honors its explicit denial",run(async()=>{
 await save({"trasversale.5.2":"allow","trasversale.5.3":"allow","trasversale.5.4":"allow","trasversale.5.7":"allow","trasversale.5.8":"allow"});await actor();
 await rejected("SELECT public.authorization_field_state_command('phase',$1,true)",[SUB]);
 await db.exec("RESET ROLE");await q("UPDATE order_campo_assignments SET is_capocantiere=true WHERE user_id=$1",[U]);await actor();
 expect(await val("SELECT public.authorization_field_state_command('phase',$1,true)",[SUB])).toMatchObject({id:SUB,complete:true});
 await save({"trasversale.5.8":"deny"});await actor();
 await rejected("SELECT public.authorization_field_state_command('phase',$1,false)",[SUB]);
}));
it("validates only unusable new combinations and preserves an inherited state plus reopening",run(async()=>{
 await save({"trasversale.5.7":"allow"});
 const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 await rejected("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"trasversale.5.4":{decision:"deny",scope:"assigned"}})],"22023");
 await rejected("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"trasversale.5.2":{decision:"deny",scope:"assigned"}})],"22023");
}));
