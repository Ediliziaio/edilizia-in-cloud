import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationEmailDatabase, EMAIL_TEST_MESSAGE as M, EMAIL_TEST_OUTBOX as O } from "../fixtures/authorizationEmailDatabase";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U, AUTH_ADMIN as ADMIN } from "../fixtures/authorizationDatabase";

let db: PGlite;
const child="10000000-0000-4000-8000-000000000004";
const actions=[...Array.from({length:9},(_,i)=>`email_operativa.${i+1}`),...Array.from({length:3},(_,i)=>`email_caselle.${i+1}`)];
const query=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const value=async(sql:string,args:unknown[]=[])=>Object.values((await query(sql,args)).rows[0])[0];
const as=async(user:string,role="authenticated")=>{
 await db.exec("RESET ROLE");await query("SELECT set_config('request.jwt.claim.sub',$1,true)",[user]);await db.exec(`SET LOCAL ROLE ${role}`);
};
const run=(fn:()=>Promise<void>)=>async()=>{
 await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}
};
const grant=async(ids=actions)=>{
 await as(ADMIN);
 const revision=await value("SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A]);
 await query("SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",[A,U,revision,JSON.stringify(Object.fromEntries(ids.map(id=>[id,{decision:"allow",scope:"company"}])))]);
 await as(U);
};
beforeAll(async()=>{
 db=await authorizationEmailDatabase();
 await db.exec(readFileSync("supabase/migrations/20290902184000_action_permissions_email_personal_grants.sql","utf8"));
 for(const id of actions){
  const name=id.replace("email_", "authorization_email_").replace(".","_")+"_capacity";
  await query("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_personal_eligible(uuid,uuid,text)'::regprocedure,delegation_check=$2::regprocedure WHERE action_id=$1",[id,`private.${name}(uuid,text)`]);
 }
 await query("UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id=$1 AND company_id=$2",[U,A]);
},30_000);
afterAll(async()=>{await db?.close();});

describe("bounded positive email grants",()=>{
 it.each(actions)("saves %s through the authoritative command without changing marketing",async(id)=>run(async()=>{
  await grant([id]);
  expect(await value("SELECT public.authorization_allowed(public.authorization_snapshot(),$1,$2,false,true,true,$3)",[id,A,U])).toBe(true);
  await db.exec("RESET ROLE");
  expect(await value("SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A])).toBe(false);
 })());
 it.each([false,true])("reads/searches only owned rows through the actual native reader (restricted=%s)",async(restricted)=>run(async()=>{
  await grant();
  await query("SELECT set_config('test.email.restricted',$1,true)",[restricted?"on":"off"]);
  expect((await query("SELECT id FROM public.email_inbox")).rows).toEqual([{id:M}]);
  expect(await value("SELECT count(*)::int FROM public.email_list_threads()")).toBe(1);
  expect(await value("SELECT count(*)::int FROM public.email_list_threads(p_search_text=>'Native')")).toBe(1);
  expect(await value("SELECT count(*)::int FROM public.email_structured_search(NULL,NULL,NULL,NULL,50)")).toBe(1);
 })());
 it("permits the real personal draft, queue, reply, labels and native flag commands",run(async()=>{
  await grant();
  await query("UPDATE public.email_outbox SET subject='Granted draft',in_reply_to_id=$1 WHERE id=$2",[M,O]);
  await query("UPDATE public.email_outbox SET status='queued' WHERE id=$1",[O]);
  await query("INSERT INTO public.email_labels(company_id,user_id) VALUES($1,$2)",[A,U]);
  expect(await value("SELECT public.email_inbox_toggle_flag($1,'starred',true)",[M])).toBe(true);
  await query("SELECT public.email_mark_thread_read($1)",[M]);
  expect(await value("SELECT public.email_inbox_toggle_flag($1,'archived',true)",[M])).toBe(true);
  expect(await value("SELECT subject FROM public.email_outbox WHERE id=$1",[O])).toBe("Granted draft");
 }));
 it("permits only the owned connection and keeps manual sync separate from automatic delivery",run(async()=>{
  await grant();
  expect(await value("SELECT count(*)::int FROM public.email_oauth_connections")).toBe(1);
  await query("UPDATE public.email_oauth_connections SET provider='imap',email_address='owner@example.test' WHERE user_id=$1",[U]);
  const id=await value("SELECT id FROM public.email_oauth_connections");
  expect(await value("SELECT public.email_imap_upsert_connection('owner@example.test','imap.example.test',993,true,'owner@example.test','smtp.example.test',465,true,NULL,'custom',$1,$2)",[id,A])).toBe(id);
  await as("", "service_role");
  expect(await value("SELECT public.authorization_email_service_check($1,$2,'email_operativa.9')",[A,U])).toBe(true);
  expect(await value("SELECT public.authorization_email_delivery_check($1,$2)",[A,O])).toBe(true);
 }));
 it.each(actions)("delegates %s through real HR and fresh recipient checks",async(id)=>run(async()=>{
  const rootNode="20000000-0000-4000-8000-000000000001",childNode="20000000-0000-4000-8000-000000000002";
  await query("INSERT INTO public.profiles(id,company_id) VALUES($1,$2)",[child,A]);
  await query("INSERT INTO public.user_roles VALUES($1,'company_staff')",[child]);
  await query("INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email) VALUES($1,$2,false)",[child,A]);
  await query("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$3,$4,NULL,'Root','Synthetic'),($2,$3,$5,$1,'Child','Synthetic')",[rootNode,childNode,A,U,child]);
  await query("INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode) VALUES($1,$2,$2,$3,'company','branch')",[A,U,[id]]);
  await grant([id]);
  const saved=await value("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",[A,child,JSON.stringify({[id]:{decision:"allow",scope:"company"}})]);
  expect(saved).toMatchObject({changed:true});
  await as(child);
  const result=await value("SELECT public.authorization_allowed(public.authorization_snapshot(),$1,$2,false,true,true,$3)",[id,A,child]);
  expect(result).toBe(true);
 })());
 it("rejects unsafe aggregate own/branch scopes, foreign company and role demotion",run(async()=>{
  await db.exec("RESET ROLE");
  expect(await value("SELECT private.authorization_email_personal_eligible($1,$2,'own')",[A,U])).toBe(false);
  expect(await value("SELECT private.authorization_email_personal_eligible($1,$2,'branch')",[A,U])).toBe(false);
  expect(await value("SELECT private.authorization_email_personal_eligible($1,$2,'company')",[B,U])).toBe(false);
  await grant();
  await db.exec("RESET ROLE");
  await query("UPDATE public.user_roles SET role='customer' WHERE user_id=$1",[U]);
  await as(U);
  expect((await query("SELECT id FROM public.email_inbox")).rows).toEqual([]);
  expect(await value("SELECT public.authorization_email_read_context() #>> ARRAY[$1,'email_operativa.5','allowed']",[A])).toBe("false");
 }));
 it.each(["inactive","expired"])("re-evaluates %s secondary membership rather than keeping a stale personal grant",async(status)=>run(async()=>{
  await grant();
  await db.exec("RESET ROLE");
  await query("UPDATE public.profiles SET company_id=$1 WHERE id=$2",[B,U]);
  await query("INSERT INTO public.multi_company_access(user_id,company_id,access_role,status,expires_at) VALUES($1,$2,'company_staff',$3,$4)",[U,A,status==="inactive"?"inactive":"active",status==="expired"?"2020-01-01":null]);
  await as(U);
  expect((await query("SELECT id FROM public.email_inbox")).rows).toEqual([]);
  await db.exec("RESET ROLE");
  expect(await value("SELECT private.authorization_email_personal_eligible($1,$2,'company')",[A,U])).toBe(false);
 })());
 it("keeps sender and DNS delegation separate through the real command",run(async()=>{
  await db.exec("RESET ROLE");
  const ids=["email_caselle.4","email_caselle.5"];
  for(const id of ids){
   const kind=id.endsWith("4")?"sender":"dns";
   await query("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check=$2::regprocedure WHERE action_id=$1",[id,`private.authorization_email_${kind}_delegation_capacity(uuid,text)`]);
  }
  await query("INSERT INTO public.profiles(id,company_id) VALUES($1,$2)",[child,A]);
  await query("INSERT INTO public.user_roles VALUES($1,'company_staff')",[child]);
  await query("INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email) VALUES($1,$2,false)",[child,A]);
  await query("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",[A,U,child]);
  await query("INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode) VALUES($1,$2,$2,ARRAY['email_caselle.5'],'company','branch')",[A,U]);
  await grant(["email_caselle.5"]);
  await query("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",[A,child,JSON.stringify({"email_caselle.5":{decision:"allow",scope:"company"}})]);
  await as("","service_role");
  expect(await value("SELECT public.authorization_email_settings_check($1,$2,'email_caselle.5')",[A,child])).toBe(true);
  expect(await value("SELECT public.authorization_email_settings_check($1,$2,'email_caselle.4')",[A,child])).toBe(false);
 }));
});
