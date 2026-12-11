import { afterAll, beforeAll, expect, it, vi } from "vitest";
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
import { segnaFase } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/segna_fase";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";
import { DbMinimo } from "../helpers/edgeFinto";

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
const NEW_PHASE="af190000-0000-4000-8000-000000000007";
const actions=Array.from({length:8},(_,n)=>`trasversale.5.${n+1}`);
beforeAll(async()=>{
 if(process.env.EIC_AUTH_FIELD_CHANNELS_PG==="1"){
  if(process.env.EIC_AUTH_LOCAL_TEST!=="1")throw Error("Only the isolated local cluster is accepted");
  const{Client:PgClient}=createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg"))as{Client:new(config:object)=>Client};
  const config={host:"127.0.0.1",port:Number(process.env.EIC_AUTH_ORDERS_PG_PORT??6556),user:"postgres",connectionTimeoutMillis:3000};
  control=new PgClient({...config,database:"postgres"});await control.connect();
  expect(Object.values((await control.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
  await control.query("CREATE DATABASE authorization_field_channels_fixture");
  const client=new PgClient({...config,database:"authorization_field_channels_fixture"});await client.connect();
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
        `supabase/migrations/20290911${v}_action_permissions_${n}.sql`,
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
  await db.exec(readFileSync("supabase/migrations/20290911230000_action_permissions_field_mutation_fence.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20290912010000_action_permissions_field_atomic_photos.sql","utf8"));
  await db.exec(`CREATE SCHEMA storage;CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,UNIQUE(bucket_id,name));
   ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
   GRANT USAGE ON SCHEMA storage TO authenticated;
   CREATE POLICY native_storage_tenant ON storage.objects FOR ALL TO authenticated USING(bucket_id='campo-rapportini' AND split_part(name,'/',1)=public.get_my_company_id()::text) WITH CHECK(bucket_id='campo-rapportini' AND split_part(name,'/',1)=public.get_my_company_id()::text);`);
  const nativeStorage=readFileSync("supabase/migrations/20290801123800_commercial_storage_access.sql","utf8");
  await db.exec(nativeStorage.match(/CREATE FUNCTION private\.commercial_storage_uuid\([\s\S]*?\$\$;/)![0]);
  await db.exec(readFileSync("supabase/migrations/20290912169000_action_permissions_field_administration_and_photos.sql","utf8"));
  await q("UPDATE staff_permissions SET must_change_password=false,can_view_orders=false,can_edit_orders=false WHERE user_id=$1",[U]);
  await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY($1)",[actions]);
  await q("INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",[SUB,A,O]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)",[U]);
},60000);

it("rejects valued INSERT photos for mixed office staff, retains native SQL NULL rejection and accepts default/JSON null/empty photos",run(async()=>{
 await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET can_edit_orders=true,can_view_orders=true WHERE user_id=$1",[U]);
 await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);
 await save({"trasversale.5.6":"deny"});await actor();
 await rejected("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,'[\"forged\"]')",[NEW_PHASE,A,O]);
 await rejected("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,NULL)",[NEW_PHASE,A,O],"23502");
 for(const photos of["null","[]"]){
  await q("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,$4)",[NEW_PHASE,A,O,photos]);
  await db.exec("RESET ROLE");await q("DELETE FROM order_work_phases WHERE id=$1",[NEW_PHASE]);await actor();
 }
 await q("INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",[NEW_PHASE,A,O]);
}));
it("retains inherited photo INSERTs and requires an existing whole-order source for new positive photos",run(async()=>{
 await db.exec("RESET ROLE");await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);await q("UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true WHERE user_id=$1",[U]);await actor();
 await q("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,'[\"inherited\"]')",[NEW_PHASE,A,O]);
 await db.exec("RESET ROLE");await q("DELETE FROM order_work_phases WHERE id=$1",[NEW_PHASE]);
 await save({"trasversale.5.6":"allow"});await actor();
 await rejected("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,'[\"not-my-future-phase\"]')",[NEW_PHASE,A,O]);
 await db.exec("RESET ROLE");await q("UPDATE order_campo_assignments SET da_lavori=false WHERE user_id=$1",[U]);await actor();
 await q("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,'[\"assigned-order\"]')",[NEW_PHASE,A,O]);
}));

const service=async()=>{await db.exec("RESET ROLE;SET LOCAL request.jwt.claim.sub='';SET LOCAL request.jwt.claims='{}';SET LOCAL ROLE service_role");};
const rpc=async(name:string,args:Record<string,unknown>):Promise<{data:unknown;error:unknown}>=>{
 await service();await db.exec("SAVEPOINT rpc_call");
 try{
  const sql=name==="authorization_field_whatsapp_phases"?"SELECT public.authorization_field_whatsapp_phases($1,$2,$3)"
   :"SELECT public.authorization_field_whatsapp_complete($1,$2,$3,$4,$5)";
  const values=name==="authorization_field_whatsapp_phases"?[args._company,args._actor,args._order]
   :[args._company,args._actor,args._order,args._phase,args._photo];
  return{data:await val(sql,values),error:null};
 }catch(error){await db.exec("ROLLBACK TO rpc_call");return{data:null,error};}
 finally{await db.exec("RELEASE rpc_call");}
};
const channel=async()=>{
 await db.exec("RESET ROLE");await q("UPDATE order_work_phases SET name=CASE WHEN id=$1 THEN 'Massetto assegnato' ELSE 'Massetto riservato' END,status='in_corso'",[F]);
 const transport=new DbMinimo();
 transport.tabelle.orders=[{id:O,company_id:A,description:"Native isolated site",order_code:"A1",percentuale_avanzamento:100}];
 transport.tabelle.order_work_subphases=[];
 let afterDownload:(()=>Promise<void>)|undefined;
 const download=vi.fn(async():Promise<{data:Blob;error:null}>=>{await afterDownload?.();return{data:new Blob(["synthetic photo"],{type:"image/jpeg"}),error:null};});
 let afterUpload:(()=>Promise<void>)|undefined,beforeSecondRead:(()=>Promise<void>)|undefined;
 const upload=vi.fn(async(name:string):Promise<{data:{path:string};error:null}>=>{
  await db.exec("RESET ROLE");await q("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[name]);
  await afterUpload?.();return{data:{path:name},error:null};
 });
 const remove=vi.fn(async(names:string[]):Promise<{data:unknown[];error:null}>=>{await db.exec("RESET ROLE");await q("DELETE FROM storage.objects WHERE name=ANY($1)",[names]);return{data:[],error:null};});
 let reads=0;
 const client=Object.assign(transport,{
  rpc:async(name:string,args:Record<string,unknown>)=>{
   if(name==="authorization_field_whatsapp_phases"&&++reads===2)await beforeSecondRead?.();
   return rpc(name,args);
  },
  storage:{from:()=>({download,upload,remove,getPublicUrl:(name:string)=>({data:{publicUrl:`https://local.example.test/storage/v1/object/public/campo-rapportini/${name}`}})})},
 });
 const ctx={supabase:client,company_id:A,user_id:U,employee_id:E,kind:"operaio",mediaCorrente:{tipo:"image",storagePath:"verified.jpg",url:""}}as unknown as ToolCtx;
 return{ctx,download,upload,remove,transport,setAfterDownload:(fn:()=>Promise<void>)=>{afterDownload=fn;},setAfterUpload:(fn:()=>Promise<void>)=>{afterUpload=fn;},setBeforeSecondRead:(fn:()=>Promise<void>)=>{beforeSecondRead=fn;}};
};

it("limits the real WhatsApp handler's names to assigned phases and commits a permitted photo/state through the real SQL callback",run(async()=>{
 await save({"trasversale.5.2":"allow","trasversale.5.4":"allow","trasversale.5.6":"allow"});const c=await channel();
 const unknown=await segnaFase(c.ctx,{fase:"riservato",order_id:O});
 expect(unknown.ok).toBe(false);expect(unknown.user_message).not.toContain("Massetto riservato");
 expect(c.upload).not.toHaveBeenCalled();
 const result=await segnaFase(c.ctx,{fase:"assegnato",order_id:O});
 expect(result.ok).toBe(true);expect(c.upload).toHaveBeenCalledTimes(1);
 await db.exec("RESET ROLE");expect(await val("SELECT status FROM order_work_phases WHERE id=$1",[F])).toBe("completata");
 expect(await val("SELECT jsonb_array_length(foto_urls) FROM order_work_phases WHERE id=$1",[F])).toBe(1);
}));
it("allows state with deny6 without downloading or copying the incoming image",run(async()=>{
 await save({"trasversale.5.4":"allow","trasversale.5.6":"deny"});const c=await channel();
 expect((await segnaFase(c.ctx,{fase:"assegnato",order_id:O})).ok).toBe(true);
 expect(c.upload).not.toHaveBeenCalled();expect(c.download).not.toHaveBeenCalled();
 await db.exec("RESET ROLE");expect(await val("SELECT foto_urls FROM order_work_phases WHERE id=$1",[F])).toEqual([]);
}));
it("enforces deny2 and deny4 in the real service handler before any upload or write",run(async()=>{
 const c=await channel();
 for(const action of["trasversale.5.2","trasversale.5.4"]){
  await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1",[U]);await save({[action]:"deny"});
  expect((await segnaFase(c.ctx,{fase:"assegnato",order_id:O})).ok).toBe(false);
 }
 expect(c.upload).not.toHaveBeenCalled();expect(c.download).not.toHaveBeenCalled();
 await db.exec("RESET ROLE");expect(await val("SELECT status FROM order_work_phases WHERE id=$1",[F])).toBe("in_corso");
}));
it("rechecks assignment before upload and removes an uploaded copy when a permission is revoked before commit",run(async()=>{
 await save({"trasversale.5.4":"allow","trasversale.5.6":"allow"});const c=await channel();
 c.setBeforeSecondRead(async()=>{await db.exec("RESET ROLE");await q("DELETE FROM order_employees WHERE order_id=$1",[O]);});
 expect((await segnaFase(c.ctx,{fase:"assegnato",order_id:O})).ok).toBe(false);expect(c.upload).not.toHaveBeenCalled();
 await db.exec("RESET ROLE");await q("INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",[O,E,F]);
 const revoked=await channel();revoked.setAfterUpload(async()=>{await save({"trasversale.5.6":"deny"});});
 expect((await segnaFase(revoked.ctx,{fase:"assegnato",order_id:O})).ok).toBe(false);
 expect(revoked.upload).toHaveBeenCalledTimes(1);expect(revoked.remove).toHaveBeenCalledTimes(1);
 await db.exec("RESET ROLE");expect(await val("SELECT status FROM order_work_phases WHERE id=$1",[F])).toBe("in_corso");
 expect(await val("SELECT count(*)::int FROM storage.objects")).toBe(0);
}));
it("exposes no service actor facade to authenticated/anon clients and binds uploads to the real phase parent",run(async()=>{
 await actor();await rejected("SELECT public.authorization_field_whatsapp_phases($1,$2,$3)",[A,AUTH_ADMIN,O]);
 await rejected("SELECT public.authorization_field_whatsapp_complete($1,$2,$3,$4,NULL)",[A,AUTH_ADMIN,O,F]);
 await save({"trasversale.5.4":"allow","trasversale.5.6":"allow"});await service();
 await rejected("SELECT public.authorization_field_whatsapp_complete($1,$2,$3,$4,$5)",[A,U,O,F,`https://local.example.test/storage/v1/object/public/campo-rapportini/${A}/${O2}/fasi/${F}/17000_whatsapp.jpg`]);
}));
it("does not upload after a photo revocation during download, and still completes an authorized state",run(async()=>{
 await save({"trasversale.5.4":"allow","trasversale.5.6":"allow"});const c=await channel();
 c.setAfterDownload(async()=>{await save({"trasversale.5.6":"deny"});});
 expect((await segnaFase(c.ctx,{fase:"assegnato",order_id:O})).ok).toBe(true);
 expect(c.download).toHaveBeenCalledTimes(1);expect(c.upload).not.toHaveBeenCalled();
 await db.exec("RESET ROLE");expect(await val("SELECT foto_urls FROM order_work_phases WHERE id=$1",[F])).toEqual([]);
}));
it("preserves the native no-UID employee tool without inventing an authenticated identity",run(async()=>{
 const c=await channel();c.transport.tabelle.order_work_phases=[{id:F,company_id:A,order_id:O,name:"Massetto assegnato",status:"in_corso",foto_urls:[]}];
 c.ctx.user_id=null;c.ctx.mediaCorrente=null;
 const result=await segnaFase(c.ctx,{fase:"assegnato",order_id:O});
 expect(result.ok).toBe(true);
 expect(c.transport.tabelle.order_work_phases[0]).toMatchObject({status:"completata",completata_da:null});
 expect(c.transport.scritture).toHaveLength(1);
}));
afterAll(async()=>{await db?.close();if(control){await control.query("DROP DATABASE IF EXISTS authorization_field_channels_fixture");await control.end();}});
const save=async(rules:Record<string,"allow"|"deny"|"inherit">)=>{
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 return val("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"assigned"}])))]);
};

// This reduced schema uses controlled native-source RLS; the full-history
// field-chain fixture separately proves real REST INSERT authority/policies.
beforeAll(async()=>{
 await db.exec(`ALTER TABLE public.order_work_phases ALTER COLUMN foto_urls SET NOT NULL;
  GRANT INSERT ON public.order_work_phases TO authenticated;
  CREATE POLICY field_native_office_insert ON public.order_work_phases FOR INSERT TO authenticated
  WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id)
   AND company_id=public.get_order_company_id(order_id));
  GRANT USAGE ON SCHEMA public,auth TO service_role;`);
 await db.exec("BEGIN");
 try{
  await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);await q("UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true WHERE user_id=$1",[U]);
  await save({"trasversale.5.6":"deny"});await actor();
  // Before the follow-up, the real fase_campi_protetti INSERT guard accepts
  // valued photos even with deny6; its source returns after the tenant check.
  await q("INSERT INTO order_work_phases(id,company_id,order_id,foto_urls) VALUES($1,$2,$3,'[\"before-fix\"]')",[NEW_PHASE,A,O]);
  expect(await val("SELECT foto_urls FROM order_work_phases WHERE id=$1",[NEW_PHASE])).toEqual(["before-fix"]);
 }finally{await db.exec("ROLLBACK;RESET ROLE");}
 await db.exec(readFileSync("supabase/migrations/20290912169500_action_permissions_field_insert_and_whatsapp.sql","utf8"));
},60000);
