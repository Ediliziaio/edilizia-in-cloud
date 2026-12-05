import {afterAll,beforeAll,describe,expect,it} from "vitest";
import type {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {authorizationEmailDatabase,EMAIL_TEST_MESSAGE as M,EMAIL_TEST_OUTBOX as O} from "../fixtures/authorizationEmailDatabase";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN as ADMIN} from "../fixtures/authorizationDatabase";
let db:PGlite;
const C="10000000-0000-4000-8000-000000000004",X="ef600000-0000-4000-8000-000000000001",Y="ef600000-0000-4000-8000-000000000002";
const query=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const value=async(sql:string,args:unknown[]=[])=>Object.values((await query(sql,args)).rows[0])[0];
const as=async(user=U)=>{await db.exec("RESET ROLE");await query("SELECT set_config('request.jwt.claim.sub',$1,true)",[user]);await db.exec("SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const grant=async()=>{await as(ADMIN);const rev=await value("SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A]);await query("SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",[A,U,rev,JSON.stringify({"email_caselle.6":{decision:"allow",scope:"company"}})]);await as();};
beforeAll(async()=>{
 db=await authorizationEmailDatabase();
 await db.exec(readFileSync("supabase/migrations/20290810184000_action_permissions_email_personal_grants.sql","utf8"));
 await db.exec(`CREATE FUNCTION public.puo_incassare_fatture(uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 ALTER TABLE public.documenti_fiscali ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.documenti_fiscali TO authenticated;
 ALTER TABLE public.documenti_fiscali ADD source_visible boolean DEFAULT true;
 CREATE POLICY native_document_source ON public.documenti_fiscali FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND source_visible);
 ALTER TABLE public.email_delivery_log ADD commercial_source_outbox_id uuid;
 ALTER POLICY native_company ON public.email_delivery_log USING(public.has_role(auth.uid(),'super_admin'));
 REVOKE SELECT ON public.email_delivery_log FROM authenticated;
 UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='${U}';
 INSERT INTO public.email_outbox(id,company_id,user_id)VALUES('${X}','${A}','${C}'),('${Y}','${B}','${U}');
 INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,commercial_source_outbox_id,metadata)VALUES
 ('${A}','2026-02-01','owned@example.test','Own delivery receipt','delivered','${O}','{}'),
 ('${A}','2026-02-02','private@example.test','Coworker private delivery','sent','${X}','{}'),
 ('${B}','2026-02-03','foreign@example.test','Foreign tenant delivery','sent','${Y}','{}');`);
 await db.exec(readFileSync("supabase/migrations/20290810185000_action_permissions_email_document_receipts.sql","utf8"));
 await db.exec(readFileSync("supabase/migrations/20290810186000_action_permissions_email_receipt_projection.sql","utf8"));
 await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_receipt_capacity(uuid,text)'::regprocedure WHERE action_id='email_caselle.6'");
},30_000);
afterAll(async()=>{await db?.close();});
describe("finite delivery receipt authority",()=>{
 it("allows own persisted receipts and native documents without marketing or raw log grants",run(async()=>{
  await grant();
  const rows=(await query("SELECT oggetto FROM public.authorization_email_delivery_history($1)",[A])).rows;
  expect(rows).toEqual([{oggetto:"Own delivery receipt"},{oggetto:"Native document"}]);
  expect(await value("SELECT count(*)::int FROM public.authorization_email_delivery_history($1)",[B])).toBe(0);
  expect(await value("SELECT has_table_privilege('authenticated','public.email_delivery_log','SELECT')")).toBe(false);
 }));
 it("an explicit receipt grant never reaches a coworker's private outbox",run(async()=>{
  await grant();await query("DELETE FROM public.email_outbox WHERE id=$1",[O]);
  expect((await query("SELECT oggetto FROM public.authorization_email_delivery_history($1)",[A])).rows).toEqual([{oggetto:"Native document"}]);
 }));
 it("keeps document receipt denials and native document RLS authoritative",run(async()=>{
  await grant();await db.exec("RESET ROLE");
  await query("UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_documenti.3}', '{\"decision\":\"deny\",\"scope\":\"company\"}') WHERE user_id=$1 AND company_id=$2",[U,A]);await as();
  expect((await query("SELECT oggetto FROM public.authorization_email_delivery_history($1)",[A])).rows).toEqual([{oggetto:"Own delivery receipt"}]);
  await db.exec("RESET ROLE");await query("UPDATE public.staff_permissions SET action_permissions=action_permissions#-'{actions,email_documenti.3}' WHERE user_id=$1 AND company_id=$2",[U,A]);
  await query("UPDATE public.documenti_fiscali SET source_visible=false WHERE id=$1",[M]);await as();
  expect((await query("SELECT oggetto FROM public.authorization_email_delivery_history($1)",[A])).rows).toEqual([{oggetto:"Own delivery receipt"}]);
 }));
 it("fresh denial or role demotion revokes the finite reader immediately",run(async()=>{
  await grant();await db.exec("RESET ROLE");await query("UPDATE public.user_roles SET role='customer' WHERE user_id=$1",[U]);await as();
  expect(await value("SELECT count(*)::int FROM public.authorization_email_delivery_history($1)",[A])).toBe(0);
 }));
 it("preserves financial readonly and the legacy super-admin route",run(async()=>{
  await grant();await db.exec("RESET ROLE");await query("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await as();
  expect(await value("SELECT count(*)::int FROM public.authorization_email_delivery_history($1)",[A])).toBe(2);
  await db.exec("RESET ROLE;GRANT SELECT ON public.email_delivery_log TO authenticated");await query("UPDATE public.user_roles SET role='super_admin' WHERE user_id=$1",[U]);await as();
  expect(await value("SELECT count(*)::int FROM public.authorization_email_delivery_history($1)",[A])).toBe(3);
 }));
 it("delegates only receipt access in the real HR branch and proves the child's own API",run(async()=>{
  await query("INSERT INTO public.profiles(id,company_id)VALUES($1,$2)",[C,A]);await query("INSERT INTO public.user_roles VALUES($1,'company_staff')",[C]);await query("INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email)VALUES($1,$2,false)",[C,A]);
  await query("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome)VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",[A,U,C]);
  await query("INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['email_caselle.6'],'company','branch')",[A,U]);await grant();
  expect(await value("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",[A,C,JSON.stringify({"email_caselle.6":{decision:"allow",scope:"company"}})])).toMatchObject({changed:true});
  await as(C);expect((await query("SELECT oggetto FROM public.authorization_email_delivery_history($1)",[A])).rows).toEqual([{oggetto:"Coworker private delivery"}]);
  await db.exec("RESET ROLE");expect(await value("SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[C,A])).toBe(false);
 }));
});
