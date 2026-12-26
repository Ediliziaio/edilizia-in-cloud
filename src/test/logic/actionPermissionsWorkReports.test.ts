import { afterAll, beforeAll, expect, it } from "vitest";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync,writeFileSync,mkdtempSync,rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve,join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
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
import { authorizationWorkReportOfficeFixture } from "../fixtures/authorizationWorkReportOffice";
import { authorizationWorkReportsFixture } from "../fixtures/authorizationWorkReports";
import { creaRapportino } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_rapportino";
import { aggiungiAttivitaRapportino } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/aggiungi_attivita_rapportino";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";
import { DbMinimo } from "../helpers/edgeFinto";

const O = "af190000-0000-4000-8000-000000000001",
  O2 = "af190000-0000-4000-8000-000000000002",
  OB = "af190000-0000-4000-8000-000000000003",
  F = "af190000-0000-4000-8000-000000000004",
  E = "af190000-0000-4000-8000-000000000005",
  SUB = "af190000-0000-4000-8000-000000000006",
  FOREIGN_PHASE="af190000-0000-4000-8000-000000000007",
  OTHER_ORDER_PHASE="af190000-0000-4000-8000-000000000008";
interface Db { exec(sql: string): Promise<unknown>; query<T extends Record<string, unknown>>(sql: string,args?:unknown[]):Promise<{rows:T[]}>; close():Promise<void> }
interface Client { connect():Promise<void>; end():Promise<void>; query(sql:string,args?:unknown[]):Promise<{rows:Record<string,unknown>[]}> }
let db:Db,control:Client|undefined;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(sql:string,args:unknown[]=[],code="42501")=>{await db.exec("SAVEPOINT expected_denial");try{await expect(q(sql,args)).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO expected_denial;RELEASE expected_denial");}};
const actions=Array.from({length:9},(_,n)=>`can_view_giornale_lavori.${n+1}`);
beforeAll(async()=>{
 if(process.env.EIC_AUTH_WORK_REPORTS_PG==="1"){
  if(process.env.EIC_AUTH_LOCAL_TEST!=="1")throw Error("Only the isolated local cluster is accepted");
  const{Client:PgClient}=createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg"))as{Client:new(config:object)=>Client};
  const config={host:"127.0.0.1",port:Number(process.env.EIC_AUTH_ORDERS_PG_PORT??6556),user:"postgres",connectionTimeoutMillis:3000};
  control=new PgClient({...config,database:"postgres"});await control.connect();
  expect(Object.values((await control.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
  await control.query("CREATE DATABASE authorization_work_reports_fixture");
  const client=new PgClient({...config,database:"authorization_work_reports_fixture"});await client.connect();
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
    ["000100", "compatibility"],
    ["000200", "runtime"],
    ["000300", "delegation"],
    ["000400", "resource_bindings"],
    ["000500", "field_scopes"],
    ["000600", "preserve_inherited"],
    ["000700", "field_reads"],
    ["000800", "field_children"],
    ["000900", "field_assignment_batch"],
    ["001000", "field_progress_reads"],
    ["001100", "field_progress_children"],
    ["001200", "field_existing_phase_rpc"],
    ["001300", "field_existing_quantities_rpc"],
    ["001400", "field_existing_role_rpc"],
    ["001500", "field_raw_reads"],
    ["001600", "field_state_commands"],
    ["001700", "field_report_scope"],
    ["001800", "field_progress_rollup"],
    ["001900", "field_sites"],
    ["002000", "field_existing_sites"],
    ["002100", "field_report_preflight"],
    ["002200", "field_site_headers"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20300131${v}_action_permissions_${n}.sql`,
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
  await db.exec(readFileSync("supabase/migrations/20300131002300_action_permissions_field_mutation_fence.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20300131002400_action_permissions_field_atomic_photos.sql","utf8"));
  await db.exec(`CREATE SCHEMA storage;CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,UNIQUE(bucket_id,name));
   ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
   GRANT USAGE ON SCHEMA storage TO authenticated;
   CREATE POLICY native_storage_tenant ON storage.objects FOR ALL TO authenticated USING(bucket_id IN('campo-rapportini','foto-cantiere') AND split_part(name,'/',1)=public.get_my_company_id()::text) WITH CHECK(bucket_id IN('campo-rapportini','foto-cantiere') AND split_part(name,'/',1)=public.get_my_company_id()::text);`);
  const nativeStorage=readFileSync("supabase/migrations/20290801123800_commercial_storage_access.sql","utf8");
  await db.exec(nativeStorage.match(/CREATE FUNCTION private\.commercial_storage_uuid\([\s\S]*?\$\$;/)![0]);
  await db.exec(readFileSync("supabase/migrations/20300131010400_action_permissions_field_administration_and_photos.sql","utf8"));
  await q("UPDATE staff_permissions SET must_change_password=false,can_view_orders=false,can_edit_orders=false WHERE user_id=$1",[U]);
  await db.exec(authorizationWorkReportsFixture);
  await db.exec(`ALTER TABLE public.campo_rapportini ADD COLUMN note text,ADD COLUMN meteo text,ADD COLUMN source text,ADD COLUMN whatsapp_message_id uuid;
   CREATE FUNCTION private.office_visible_order(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=$1 AND o.company_id=public.get_my_company_id())$$;
   CREATE OR REPLACE VIEW public.campo_rapportini_visibili WITH(security_barrier=true,security_invoker=false) AS SELECT r.* FROM public.campo_rapportini r WHERE private.office_visible_order(r.order_id);
   CREATE TABLE public.giornale_foto(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,giornale_id uuid);
   CREATE TABLE public.giornale_annotazioni(LIKE public.giornale_foto INCLUDING ALL);CREATE TABLE public.giornale_eventi(LIKE public.giornale_foto INCLUDING ALL);
   GRANT SELECT,INSERT,UPDATE,DELETE ON public.campo_rapportini_visibili TO authenticated;
   GRANT USAGE ON SCHEMA public,auth TO service_role;`);
  await db.exec(`CREATE FUNCTION private.authorization_orders_lock(uuid,uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||$1::text,0));END$$;`);
  await db.exec(readFileSync("supabase/migrations/20300131015100_action_permissions_work_report_catalog.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20300131015200_action_permissions_work_reports.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20300131015300_action_permissions_work_reports_surfaces.sql","utf8"));
  await db.exec(readFileSync("supabase/migrations/20300131015400_action_permissions_work_reports_whatsapp.sql","utf8"));
  await db.exec(authorizationWorkReportOfficeFixture);
  await db.exec(readFileSync("supabase/migrations/20300131015500_action_permissions_work_reports_office_commands.sql","utf8"));
  await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY($1)",[actions]);
  await q("INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",[SUB,A,O]);
  await q("INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3),($4,$5,$6)",[FOREIGN_PHASE,B,OB,OTHER_ORDER_PHASE,A,O2]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)",[U]);
},60000);
afterAll(async()=>{await db?.close();if(control){await control.query("DROP DATABASE IF EXISTS authorization_work_reports_fixture");await control.end();}});
const save=async(rules:Record<string,"allow"|"deny"|"inherit">)=>{
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 return val("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:["can_view_giornale_lavori.2","can_view_giornale_lavori.3","can_view_giornale_lavori.4"].includes(id)?"own":"company"}])))]);
};
const R="af220000-0000-4000-8000-000000000001",J="af220000-0000-4000-8000-000000000002";
const insertReport=(state="bozza",author=U)=>q("INSERT INTO campo_rapportini(id,company_id,user_id,order_id,data_lavoro,stato,ore_lavorate,descrizione_lavori) VALUES($1,$2,$3,$4,current_date,$5,2,'Native work')",[R,A,author,O,state]);
const office=async()=>{await db.exec("RESET ROLE");await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);await q("UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true WHERE user_id=$1",[U]);};
const seedOther=async()=>{await actor(AUTH_ADMIN);await insertReport("inviato",AUTH_ADMIN);await actor();};
it("creates an own draft with a real administrator grant and sends it independently from editing the draft",run(async()=>{
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.4":"allow","can_view_giornale_lavori.3":"deny"});await actor();
 await insertReport();
 await rejected("UPDATE campo_rapportini SET descrizione_lavori='changed' WHERE id=$1",[R]);
 await q("UPDATE campo_rapportini SET stato='inviato' WHERE id=$1",[R]);
 expect(await val("SELECT stato FROM campo_rapportini WHERE id=$1",[R])).toBe("inviato");
 await db.exec("RESET ROLE");expect(await val("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",[U])).toBe(false);
}));
it("keeps creation, draft editing and sending denials separate and preserves a metadata no-op",run(async()=>{
 await save({"can_view_giornale_lavori.2":"deny"});await actor();
 await rejected("INSERT INTO campo_rapportini(id,company_id,user_id,order_id,data_lavoro,stato) VALUES($1,$2,$3,$4,current_date,'bozza')",[R,A,U,O]);
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.3":"allow","can_view_giornale_lavori.4":"deny"});await actor();
 await insertReport();await q("UPDATE campo_rapportini SET descrizione_lavori='edited own draft' WHERE id=$1",[R]);
 await rejected("UPDATE campo_rapportini SET stato='inviato' WHERE id=$1",[R]);
 await save({"can_view_giornale_lavori.3":"deny"});await actor();
 await q("UPDATE campo_rapportini SET updated_at=now(),descrizione_lavori=descrizione_lavori WHERE id=$1",[R]);
 await rejected("UPDATE campo_rapportini SET ore_lavorate=3 WHERE id=$1",[R]);
}));
it("retains the original report workflow and source denial under a positive grant",run(async()=>{
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.4":"allow"});await actor();
 await q("SELECT set_config('authorization.test_native_report','false',true)");
 await rejected("INSERT INTO campo_rapportini(id,company_id,user_id,order_id,data_lavoro,stato) VALUES($1,$2,$3,$4,current_date,'inviato')",[R,A,U,O]);
 await q("SELECT set_config('authorization.test_native_report','true',true)");await insertReport("inviato");
 await rejected("UPDATE campo_rapportini SET ore_lavorate=4 WHERE id=$1",[R]);
}));
it("requires native office approval capacity, preserves self-approval protection and honors an explicit approval denial",run(async()=>{
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);await rejected("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"can_view_giornale_lavori.6":{decision:"allow",scope:"company"}})],"22023");
 await office();await save({"can_view_giornale_lavori.6":"allow"});await seedOther();
 await q("UPDATE campo_rapportini SET stato='approvato',approvato=true,approvato_da=$2 WHERE id=$1",[R,U]);
 expect(await val("SELECT approvato FROM campo_rapportini WHERE id=$1",[R])).toBe(true);
 await db.exec("RESET ROLE");await q("DELETE FROM campo_rapportini WHERE id=$1",[R]);await actor();await insertReport("inviato");
 await rejected("UPDATE campo_rapportini SET stato='approvato',approvato=true WHERE id=$1",[R]);
 await db.exec("RESET ROLE");await q("DELETE FROM campo_rapportini WHERE id=$1",[R]);await seedOther();
 await save({"can_view_giornale_lavori.6":"deny"});await actor();await rejected("UPDATE campo_rapportini SET stato='approvato',approvato=true WHERE id=$1",[R]);
}));
it("requires a reason only for a new positive rejection rule and keeps inherited optional reasons unchanged",run(async()=>{
 await office();await seedOther();await save({"can_view_giornale_lavori.7":"allow"});await actor();
 await rejected("UPDATE campo_rapportini SET stato='rifiutato',motivo_rifiuto='  ' WHERE id=$1",[R],"22023");
 await q("UPDATE campo_rapportini SET stato='rifiutato',motivo_rifiuto='Verificare le ore' WHERE id=$1",[R]);
 expect(await val("SELECT stato FROM campo_rapportini WHERE id=$1",[R])).toBe("rifiutato");
 await db.exec("RESET ROLE");await q("DELETE FROM campo_rapportini WHERE id=$1",[R]);await seedOther();
 await save({"can_view_giornale_lavori.7":"inherit"});await actor();await q("UPDATE campo_rapportini SET stato='rifiutato',motivo_rifiuto=NULL WHERE id=$1",[R]);
}));
it("separates journal consultation and other-report consultation while preserving own receipts",run(async()=>{
 await office();await seedOther();await db.exec("RESET ROLE");await q("INSERT INTO giornale_lavori(id,company_id,order_id) VALUES($1,$2,$3)",[J,A,O]);
 await save({"can_view_giornale_lavori.1":"deny","can_view_giornale_lavori.5":"allow"});await actor();
 expect((await q("SELECT id FROM giornale_lavori")).rows).toEqual([]);expect((await q("SELECT id FROM campo_rapportini")).rows).toEqual([{id:R}]);
 await save({"can_view_giornale_lavori.1":"allow","can_view_giornale_lavori.5":"deny"});await actor();
 expect((await q("SELECT id FROM giornale_lavori")).rows).toEqual([{id:J}]);expect((await q("SELECT id FROM campo_rapportini")).rows).toEqual([]);
 await db.exec("RESET ROLE");await q("DELETE FROM campo_rapportini WHERE id=$1",[R]);await actor();await insertReport();
 expect((await q("SELECT id FROM campo_rapportini")).rows).toEqual([{id:R}]);
}));
it("also fences the actual office document projection and pre-upload receipt",run(async()=>{
 await office();await seedOther();await save({"can_view_giornale_lavori.5":"deny","can_view_giornale_lavori.2":"deny"});await actor();
 expect((await q("SELECT id FROM campo_rapportini_visibili")).rows).toEqual([]);
 expect(await val("SELECT public.authorization_work_report_preflight($1,$2,NULL)",[A,O])).toMatchObject({actor:U,company:A,order:O,report:null,create:false,send:true});
 await db.exec("RESET ROLE");await q("DELETE FROM campo_rapportini WHERE id=$1",[R]);await actor(AUTH_ADMIN);await insertReport("bozza",U);await actor();
 expect((await q("SELECT id FROM campo_rapportini_visibili")).rows).toEqual([{id:R}]);
}));
it("blocks an inherited office approval under an explicit consultation denial and validates new incompatible grants",run(async()=>{
 await office();await seedOther();await save({"can_view_giornale_lavori.5":"deny"});await actor();
 expect((await q("UPDATE campo_rapportini SET stato='approvato',approvato=true WHERE id=$1 RETURNING id",[R])).rows).toEqual([]);
 // Physical owner writes have the same auth.uid as an actual SECDEF callback;
 // the complete-history test separately exercises the real office projection.
 await db.exec("RESET ROLE");
 await rejected("UPDATE campo_rapportini SET stato='approvato',approvato=true WHERE id=$1",[R]);
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 await rejected("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"can_view_giornale_lavori.6":{decision:"allow",scope:"company"}})],"22023");
}));
const service=async()=>{await db.exec("RESET ROLE;SET LOCAL request.jwt.claim.sub='';SET LOCAL request.jwt.claims='{\"role\":\"service_role\"}';SET LOCAL request.jwt.claim.role='service_role';SET LOCAL ROLE service_role");};
const whatsapp=async()=>{
 const transport=new DbMinimo();transport.tabelle.orders=[{id:O,company_id:A,description:"Native isolated report site",order_code:"A1",deleted_at:null,status:"in_corso"}];
 await db.exec("RESET ROLE");
 transport.tabelle.order_campo_assignments=(await q("SELECT * FROM order_campo_assignments")).rows;
 transport.tabelle.order_employees=(await q("SELECT * FROM order_employees")).rows;
 let beforeSave:(()=>Promise<void>)|undefined;
 const originalRpc=transport.rpc.bind(transport);
 transport.rpc=async(name,args={})=>{
  if(name!=="whatsapp_contesto_rapportino"&&name!=="authorization_work_report_whatsapp_save")return originalRpc(name,args);
  if(name==="authorization_work_report_whatsapp_save")await beforeSave?.();
  await service();await db.exec("SAVEPOINT real_report_rpc");
  try{
   const data=name==="whatsapp_contesto_rapportino"?await val("SELECT public.whatsapp_contesto_rapportino($1,$2,$3,$4)",[args.p_company,args.p_user,args.p_order,args.p_day])
    :await val("SELECT public.authorization_work_report_whatsapp_save($1,$2,$3,$4,$5,$6)",[args._company,args._actor,args._order,args._id,args._expected_updated_at,JSON.stringify(args._patch)]);
   return{data,error:null};
  }catch(error){await db.exec("ROLLBACK TO real_report_rpc");return{data:null,error:{message:testoGrezzoErrore(error)}};}
  finally{await db.exec("RELEASE real_report_rpc");}
 };
 const ctx={supabase:transport,company_id:A,user_id:U,employee_id:E,kind:"operaio",sessionId:null,waNumberId:"synthetic",phone:"39000000000",role_grants:["rapportino.write"],locale:"it"}as unknown as ToolCtx;
 return{ctx,transport,setBeforeSave:(fn:()=>Promise<void>)=>{beforeSave=fn;},refresh:async()=>{await db.exec("RESET ROLE");transport.tabelle.campo_rapportini=(await q("SELECT to_jsonb(r) AS row FROM campo_rapportini r WHERE company_id=$1 AND user_id=$2 AND order_id=$3",[A,U,O])).rows.map(r=>r.row as Record<string,unknown>);}};
};
it("executes the real WhatsApp report handler and SQL producer, preserving exact hours and native metadata",run(async()=>{
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.4":"allow"});const c=await whatsapp();
 const result=await creaRapportino(c.ctx,{order_id:O,ore_lavorate:7.25,attivita:["Native tested work"]});
 expect(result.ok).toBe(true);await db.exec("RESET ROLE");
 expect((await q("SELECT user_id,ore_lavorate,stato,source,approvato FROM campo_rapportini")).rows).toEqual([{user_id:U,ore_lavorate:"7.25",stato:"inviato",source:"whatsapp",approvato:false}]);
 expect(await val("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",[U])).toBe(false);
}));
it("adds to an own sent report from WhatsApp without touching hours, and only with edit and send",run(async()=>{
 // Main, 07/12/2026: a un rapportino inviato e non approvato si aggiunge, resta inviato, l'ufficio vede la nota.
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.3":"allow","can_view_giornale_lavori.4":"allow"});const c=await whatsapp();
 expect((await creaRapportino(c.ctx,{order_id:O,ore_lavorate:4,attivita:["Sent work"]})).ok).toBe(true);
 await c.refresh();expect(await aggiungiAttivitaRapportino(c.ctx,{order_id:O,attivita:["Late work"]})).toMatchObject({ok:true});
 await db.exec("RESET ROLE");
 expect((await q("SELECT stato,ore_lavorate,descrizione_lavori,note LIKE 'Aggiunto dopo l’invio%' AS nota FROM campo_rapportini")).rows)
  .toEqual([{stato:"inviato",ore_lavorate:"4",descrizione_lavori:"Sent work. Late work",nota:true}]);
 // Il driver pg converte timestamptz in Date e perde i microsecondi del token di concorrenza.
 const r=await q("SELECT id,updated_at::text AS updated_at FROM campo_rapportini");const id=r.rows[0].id,v=r.rows[0].updated_at;
 await service();await rejected("SELECT public.authorization_work_report_whatsapp_save($1,$2,$3,$4,$5,$6)",[A,U,O,id,"2000-01-01",JSON.stringify({stato:"inviato",ore_lavorate:9})],"PT409");
 await service();await rejected("SELECT public.authorization_work_report_whatsapp_save($1,$2,$3,$4,$5,$6)",[A,U,O,id,v,JSON.stringify({stato:"inviato",ore_lavorate:9})],"22023");
 await service();await rejected("SELECT public.authorization_work_report_whatsapp_save($1,$2,$3,$4,$5,$6)",[A,U,O,id,v,JSON.stringify({stato:"inviato",descrizione_lavori:"Rewritten"})],"22023");
 await save({"can_view_giornale_lavori.3":"deny"});await c.refresh();
 expect((await aggiungiAttivitaRapportino(c.ctx,{order_id:O,attivita:["Forbidden late work"]})).ok).toBe(false);
}));
it("edits an own remote draft through the real WhatsApp handler and refuses revoked edit/send/create grants",run(async()=>{
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.3":"allow","can_view_giornale_lavori.4":"deny"});const c=await whatsapp();
 expect((await creaRapportino(c.ctx,{order_id:O,ore_lavorate:2,attivita:["Draft work"]},"bozza")).ok).toBe(true);
 await c.refresh();expect(await aggiungiAttivitaRapportino(c.ctx,{order_id:O,attivita:["More draft work"]})).toMatchObject({ok:true});
 await c.refresh();expect((await creaRapportino(c.ctx,{order_id:O,ore_lavorate:3})).ok).toBe(false);
 await save({"can_view_giornale_lavori.3":"deny"});await c.refresh();
 expect((await aggiungiAttivitaRapportino(c.ctx,{order_id:O,attivita:["Forbidden change"]})).ok).toBe(false);
 await db.exec("RESET ROLE");expect(await val("SELECT descrizione_lavori FROM campo_rapportini")).toBe("Draft work. More draft work");
 await q("DELETE FROM campo_rapportini");await save({"can_view_giornale_lavori.2":"deny"});await c.refresh();
 expect((await creaRapportino(c.ctx,{order_id:O,ore_lavorate:3})).ok).toBe(false);
 await db.exec("RESET ROLE");expect(await val("SELECT count(*)::int FROM campo_rapportini")).toBe(0);
}));
it("rechecks the actual assignment and policy after the existing WhatsApp preflight, before any write",run(async()=>{
 await save({"can_view_giornale_lavori.2":"allow","can_view_giornale_lavori.4":"allow"});const c=await whatsapp();
 c.setBeforeSave(async()=>{await db.exec("RESET ROLE");await q("DELETE FROM order_employees WHERE order_id=$1",[O]);});
 expect((await creaRapportino(c.ctx,{order_id:O,ore_lavorate:4})).ok).toBe(false);
 await db.exec("RESET ROLE");expect(await val("SELECT count(*)::int FROM campo_rapportini")).toBe(0);
}));
const version=async()=>await val("SELECT updated_at::text FROM campo_rapportini WHERE id=$1",[R]);
const frameCount=async()=>{await db.exec("RESET ROLE");return await val("SELECT count(*)::int FROM private.authorization_work_report_commands");};
const officeWithoutCoarse=async()=>{await office();await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET permessi_dettagliati=true,can_edit_orders=false WHERE user_id=$1",[U]);expect(await val("SELECT public.has_permission_for_company($1,'can_edit_orders',$2)",[U,A])).toBe(false);};
it("confers and executes finite approval/rejection without granting the old broad edit capability",run(async()=>{
 await officeWithoutCoarse();await seedOther();await save({"can_view_giornale_lavori.6":"allow","can_view_giornale_lavori.7":"allow"});await actor();
 expect((await q("UPDATE campo_rapportini SET stato='approvato',approvato=true WHERE id=$1 RETURNING id",[R])).rows).toEqual([]);
 expect(await val("SELECT public.authorization_work_report_office($1,'approve',$2)",[R,await version()])).toEqual({id:R});
 expect(await frameCount()).toBe(0);expect(await val("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",[U])).toBe(false);
 await actor(AUTH_ADMIN);await q("UPDATE campo_rapportini SET stato='inviato',approvato=false WHERE id=$1",[R]);await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'reject',$2,'{}','  ')",[R,await version()],"22023");
 expect(await frameCount()).toBe(0);await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'reject',$2,'{}','Dati da controllare')",[R,await version()])).toEqual({id:R});
 expect(await frameCount()).toBe(0);
}));
it("keeps own office correction and cancellation usable under deny5 without granting self-approval",run(async()=>{
 await officeWithoutCoarse();await actor(AUTH_ADMIN);await insertReport("inviato",U);
 await q("UPDATE campo_rapportini SET stato='approvato',approvato=true,approvato_da=$2 WHERE id=$1",[R,AUTH_ADMIN]);await actor();
 await save({"can_view_giornale_lavori.5":"deny","can_view_giornale_lavori.6":"deny","can_view_giornale_lavori.8":"allow","can_view_giornale_lavori.9":"allow"});await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'correct',$2,'{\"note\":\"Authorized own correction\"}','Motivo')",[R,await version()])).toEqual({id:R});
 expect(await frameCount()).toBe(0);expect(await val("SELECT approvato FROM campo_rapportini WHERE id=$1",[R])).toBe(false);expect(await val("SELECT stato FROM campo_rapportini WHERE id=$1",[R])).toBe("inviato");await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'annul_preview',$2)",[R,await version()])).toMatchObject({voci:[],fasi:[],versione:expect.any(String)});
 expect(await frameCount()).toBe(0);await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'annul',$2,'{}','Errore di compilazione')",[R,await version()])).toEqual({id:R});
 expect(await frameCount()).toBe(0);expect(await val("SELECT approvato FROM campo_rapportini WHERE id=$1",[R])).toBe(false);
 expect(await val("SELECT annullato_da FROM campo_rapportini WHERE id=$1",[R])).toBe(U);
}));
it("gates physical office corrections and the existing item correction while retaining native cost and sale prerequisites",run(async()=>{
 await office();await seedOther();await save({"can_view_giornale_lavori.9":"deny"});await actor();
 await rejected("UPDATE campo_rapportini SET note='office edit' WHERE id=$1",[R]);
 await q("UPDATE campo_rapportini SET pdf_url=pdf_url,updated_at=updated_at WHERE id=$1",[R]);
 await rejected("SELECT public.rapportino_correggi($1,$2,'{\"note\":\"office edit\"}','Motivo')",[R,await version()]);
 await officeWithoutCoarse();await save({"can_view_giornale_lavori.6":"deny","can_view_giornale_lavori.9":"allow"});
 await actor(AUTH_ADMIN);await q("UPDATE campo_rapportini SET stato='approvato',approvato=true,approvato_da=$2 WHERE id=$1",[R,AUTH_ADMIN]);
 const item="af220000-0000-4000-8000-000000000003";
 await db.exec("RESET ROLE");await q("INSERT INTO rapportino_voci_libere(id,company_id,order_id,rapportino_id,descrizione,quantita,unita) VALUES($1,$2,$3,$4,'Native item',1,'cad')",[item,A,O,R]);
 const payload={id:item,version:await val("SELECT updated_at::text FROM rapportino_voci_libere WHERE id=$1",[item]),fields:{descrizione:"Corrected item",quantita:2}};
 await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'correct_item',$2,$3,'Motivo')",[R,await version(),JSON.stringify(payload)]);
 expect(await frameCount()).toBe(0);
 await q("UPDATE staff_permissions SET can_view_costs=true,can_view_order_amounts=false WHERE user_id=$1",[U]);await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'correct_item',$2,$3,'Motivo')",[R,await version(),JSON.stringify({...payload,fields:{vendita_unitaria:10}})]);
 expect(await frameCount()).toBe(0);await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'correct_item',$2,$3,'Motivo')",[R,await version(),JSON.stringify(payload)])).toEqual({id:R});
 expect(await frameCount()).toBe(0);expect(await val("SELECT approvato FROM campo_rapportini WHERE id=$1",[R])).toBe(true);
 expect(await val("SELECT quantita FROM rapportino_voci_libere WHERE id=$1",[item])).toBe("2");
 expect(await val("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",[U])).toBe(false);
}));
it("rejects stale versions, foreign phases and accounting/firma constraints with complete private frame cleanup",run(async()=>{
 await officeWithoutCoarse();await seedOther();await save({"can_view_giornale_lavori.6":"allow","can_view_giornale_lavori.8":"allow","can_view_giornale_lavori.9":"allow"});await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'approve','2000-01-01')",[R],"PT409");
 expect(await frameCount()).toBe(0);await actor();
 for(const phase of [FOREIGN_PHASE,OTHER_ORDER_PHASE])await rejected("SELECT public.authorization_work_report_office($1,'correct',$2,$3,'Motivo')",[R,await version(),JSON.stringify({fasi_lavorate:[{phase_id:phase,percentuale:10}]})]);
 expect(await frameCount()).toBe(0);
 await q("INSERT INTO appalto_rendiconto_righe(stato,rapportino_id) VALUES('confermato',$1)",[R]);await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'annul',$2,'{}','Motivo')",[R,await version()],"23514");
 expect(await frameCount()).toBe(0);await q("DELETE FROM appalto_rendiconto_righe");
 await q("INSERT INTO giornale_lavori(company_id,order_id,stato,source_rapportini_ids) VALUES($1,$2,'firmata',$3)",[A,O,[R]]);await actor();
 await rejected("SELECT public.authorization_work_report_office($1,'annul',$2,'{}','Motivo')",[R,await version()],"23514");
 expect(await frameCount()).toBe(0);
}));
it("applies only the report's actual native phase derivation while a mixed operator's direct Campo tick stays denied",run(async()=>{
 await officeWithoutCoarse();await seedOther();await actor(AUTH_ADMIN);await q("UPDATE campo_rapportini SET fasi_lavorate=$2 WHERE id=$1",[R,JSON.stringify([{phase_id:F,percentuale:100}])]);
 await save({"can_view_giornale_lavori.6":"allow"});
 await db.exec("RESET ROLE");await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='trasversale.5.4'");
 await actor(AUTH_ADMIN);const revision=await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"trasversale.5.4":{decision:"deny",scope:"assigned"}})]);await actor();
 await rejected("SELECT public.authorization_field_state_command('phase',$1,true)",[F]);
 const lockedVersion=await version();
 await db.exec("RESET ROLE");
 await db.exec(`CREATE TABLE private.test_work_report_observed AS SELECT * FROM private.authorization_work_report_commands WITH NO DATA;
  CREATE FUNCTION private.test_work_report_observer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
   INSERT INTO private.test_work_report_observed SELECT * FROM private.authorization_work_report_commands WHERE report=NEW.id;RETURN NEW;END$$;
  CREATE TRIGGER a_test_work_report_observer BEFORE UPDATE ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION private.test_work_report_observer();
  CREATE FUNCTION private.test_work_report_escape_probe() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
   UPDATE public.order_work_phases SET percentuale=100,status='completata' WHERE id='${SUB}';RETURN NEW;END$$;
  CREATE TRIGGER zz_test_work_report_escape_probe AFTER UPDATE ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION private.test_work_report_escape_probe();`);
 await actor();await rejected("SELECT public.authorization_work_report_office($1,'approve',$2)",[R,lockedVersion]);
 expect(await frameCount()).toBe(0);
 expect(await val("SELECT count(*)::int FROM private.test_work_report_observed")).toBe(0);
 expect(await val("SELECT stato FROM campo_rapportini WHERE id=$1",[R])).toBe("inviato");
 expect(await val("SELECT percentuale FROM order_work_phases WHERE id=$1",[F])).toBe(0);
 expect(await val("SELECT percentuale FROM order_work_phases WHERE id=$1",[SUB])).toBe(0);
 await db.exec("DROP TRIGGER zz_test_work_report_escape_probe ON public.campo_rapportini");await actor();
 expect(await val("SELECT public.authorization_work_report_office($1,'approve',$2)",[R,lockedVersion])).toEqual({id:R});
 expect(await frameCount()).toBe(0);expect(await val("SELECT percentuale FROM order_work_phases WHERE id=$1",[F])).toBe(100);
 expect(await val("SELECT percentuale FROM order_work_phases WHERE id=$1",[SUB])).toBe(0);
 expect((await q("SELECT actor,company,report,order_id,report_version::text,phase_ids,action FROM private.test_work_report_observed")).rows).toEqual([
  {actor:U,company:A,report:R,order_id:O,report_version:lockedVersion,phase_ids:[F],action:"can_view_giornale_lavori.6"}]);
 await actor();await rejected("SELECT public.authorization_field_state_command('phase',$1,false)",[F]);
 await rejected("SELECT public.authorization_field_state_command('phase',$1,true)",[SUB]);
}));

it("fences actual Storage metadata and diary service export while preserving own PDFs and inherited journal access",run(async()=>{
 await office();await seedOther();await actor(AUTH_ADMIN);await db.exec("RESET ROLE");
 const ownId="af220000-0000-4000-8000-000000000004",journalPhoto=A+"/"+O+"/giornale/photo.jpg";
 await q("INSERT INTO campo_rapportini(id,company_id,user_id,order_id,data_lavoro,stato) VALUES($1,$2,$3,$4,current_date,'bozza')",[ownId,A,U,O]);
 await q("INSERT INTO giornale_lavori(id,company_id,order_id) VALUES($1,$2,$3)",[J,A,O]);
 await q("INSERT INTO storage.objects(bucket_id,name) VALUES('foto-cantiere',$1),('campo-rapportini',$2),('campo-rapportini',$3)",[journalPhoto,A+"/"+R+"/rapportino-v4-test.pdf",A+"/"+ownId+"/rapportino-v4-test.pdf"]);
 await save({"can_view_giornale_lavori.1":"deny","can_view_giornale_lavori.5":"deny","can_view_giornale_lavori.2":"deny","can_view_giornale_lavori.3":"deny"});await actor();
 expect((await q("SELECT id FROM giornale_lavori")).rows).toEqual([]);
 expect((await q("SELECT name FROM storage.objects ORDER BY name")).rows).toEqual([{name:A+"/"+ownId+"/rapportino-v4-test.pdf"}]);
 await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('campo-rapportini',$1)",[A+"/"+O+"/bozza/new-photo.jpg"]);
 await rejected("SELECT public.authorization_work_diary_service_check($1,$2)",[A,U]);
 await db.exec("RESET ROLE;SET LOCAL ROLE service_role");
 expect(await val("SELECT public.authorization_work_diary_service_check($1,$2)",[A,U])).toBe(false);
 await db.exec("RESET ROLE");await save({"can_view_giornale_lavori.1":"allow"});await actor();
 expect((await q("SELECT id FROM giornale_lavori")).rows).toEqual([{id:J}]);
 expect((await q("SELECT name FROM storage.objects WHERE bucket_id='foto-cantiere'")).rows).toEqual([{name:journalPhoto}]);
 await db.exec("RESET ROLE;SET LOCAL ROLE service_role");expect(await val("SELECT public.authorization_work_diary_service_check($1,$2)",[A,U])).toBe(true);
 await db.exec("RESET ROLE");await save({"can_view_giornale_lavori.1":"inherit"});await actor();expect((await q("SELECT id FROM giornale_lavori")).rows).toEqual([{id:J}]);
}));

it.skipIf(process.env.EIC_AUTH_WORK_REPORTS_REST!=="1")("uses real PostgREST native projection aliases/FK hints and the versioned office command",async()=>{
 if(!control||process.env.EIC_AUTH_LOCAL_TEST!=="1")throw Error("Only the isolated native REST fixture is accepted");
 await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,false)",[AUTH_ADMIN]);
 await db.exec(`ALTER TABLE public.campo_rapportini ADD CONSTRAINT campo_rapportini_order_id_fkey FOREIGN KEY(order_id) REFERENCES public.orders(id);
  ALTER TABLE public.campo_rapportini ADD CONSTRAINT campo_rapportini_user_id_fkey FOREIGN KEY(user_id) REFERENCES public.profiles(id);`);
 await db.exec("GRANT SELECT ON public.profiles TO authenticated");
 await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')",[U]);
 await q("UPDATE staff_permissions SET permessi_dettagliati=true,can_view_orders=true,can_edit_orders=false WHERE user_id=$1",[U]);
 await insertReport("inviato",AUTH_ADMIN);
 const ownId="af220000-0000-4000-8000-000000000004";
 await q("INSERT INTO campo_rapportini(id,company_id,user_id,order_id,data_lavoro,stato,ore_lavorate,descrizione_lavori) VALUES($1,$2,$3,$4,current_date,'bozza',1,'Own receipt')",[ownId,A,U,O]);
 const directory=mkdtempSync(join(tmpdir(),"eic-work-reports-rest-")),secret="isolated-work-report-native-http-proof-20261205-6559";
 const token=(id:string)=>{const enc=(value:object)=>Buffer.from(JSON.stringify(value)).toString("base64url"),body=enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:id,role:"authenticated",exp:Math.floor(Date.now()/1000)+300});return body+"."+createHmac("sha256",secret).update(body).digest("base64url");};
 writeFileSync(join(directory,"postgrest.conf"),`db-uri = "postgresql://postgres@127.0.0.1:${process.env.EIC_AUTH_ORDERS_PG_PORT??6556}/authorization_work_reports_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6559\nadmin-server-port = 6558\n`);
 const server=spawn(process.env.EIC_AUTH_PGRST_BIN??"/Users/andriciuc/outputs/implementazione-permessi-20261203/postgrest-16.6",[join(directory,"postgrest.conf")]);let logs="";
 server.stdout.on("data",chunk=>{logs+=String(chunk);});server.stderr.on("data",chunk=>{logs+=String(chunk);});
 const request=async(path:string,body?:Record<string,unknown>,id=U)=>{const response=await fetch("http://127.0.0.1:6559/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+token(id),"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(3000)});const data:unknown=await response.json();expect({status:response.status,data},logs).toMatchObject({status:200});return data;};
 const grant=async(rules:Record<string,"allow"|"deny"|"inherit">)=>request("rpc/authorization_save_user",{_company:A,_target:U,_expected_revision:await val("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1",[U]),_legacy_patch:{},_action_changes:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))},AUTH_ADMIN);
 try{
  // «/» descrive tutto lo schema e può superare i 250 ms: la prontezza la dice /ready, a cache dello schema caricata.
  let up=false;for(let attempt=0;attempt<60&&!up;attempt++){try{up=(await fetch("http://127.0.0.1:6558/ready",{signal:AbortSignal.timeout(250)})).status===200;}catch{/* Own listener starting. */}if(!up)await new Promise(resolve=>setTimeout(resolve,50));}expect(up,logs).toBe(true);
  await grant({"can_view_giornale_lavori.5":"allow","can_view_giornale_lavori.6":"allow"});
  expect(await request(`campo_rapportini_visibili?id=eq.${R}&select=id,ordine:orders!campo_rapportini_order_id_fkey(id),autore:profiles!campo_rapportini_user_id_fkey(id)`)).toEqual([{id:R,ordine:{id:O},autore:{id:AUTH_ADMIN}}]);
  expect(await request(`orders?id=eq.${O}&select=id,reports:campo_rapportini_visibili!campo_rapportini_order_id_fkey(id)&reports.id=eq.${R}`)).toEqual([{id:O,reports:[{id:R}]}]);
  expect(await request("rpc/authorization_work_report_office",{_report:R,_action:"approve",_version:await version()})).toEqual({id:R});
  expect(await val("SELECT approvato_da FROM campo_rapportini WHERE id=$1",[R])).toBe(U);
  await grant({"can_view_giornale_lavori.5":"deny","can_view_giornale_lavori.6":"inherit"});
  expect(await request(`campo_rapportini_visibili?id=eq.${R}&select=id`)).toEqual([]);
  expect(await request(`campo_rapportini_visibili?id=eq.${ownId}&select=id`)).toEqual([{id:ownId}]);
  expect(await frameCount()).toBe(0);
 }finally{
  if(server.exitCode===null){server.kill("SIGTERM");await new Promise<void>(resolve=>{server.once("exit",()=>resolve());setTimeout(()=>{if(server.exitCode===null)server.kill("SIGKILL");resolve();},3000).unref();});}
  rmSync(directory,{recursive:true,force:true});
 }
},15000);
