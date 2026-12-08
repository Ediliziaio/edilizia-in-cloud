import { afterAll,beforeAll,describe,expect,it } from "vitest";
import type {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {authorizationEmailDatabase,EMAIL_TEST_MESSAGE as M} from "../fixtures/authorizationEmailDatabase";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN as ADMIN} from "../fixtures/authorizationDatabase";
let db:PGlite;
const D="ef500000-0000-4000-8000-000000000051", F="ef500000-0000-4000-8000-000000000052";
const query=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const value=async(sql:string,args:unknown[]=[])=>Object.values((await query(sql,args)).rows[0])[0];
const as=async(user=U,role="authenticated")=>{await db.exec("RESET ROLE");await query("SELECT set_config('request.jwt.claim.sub',$1,true)",[user]);await db.exec(`SET LOCAL ROLE ${role}`);};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const grant=async(ids=["email_documenti.1","email_documenti.2","email_documenti.3"],target=U)=>{
 await as(ADMIN);const revision=await value("SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[target,A]);
 await query("SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",[A,target,revision,JSON.stringify(Object.fromEntries(ids.map(id=>[id,{decision:"allow",scope:"company"}])))]);
 await as(target);
};
beforeAll(async()=>{
 db=await authorizationEmailDatabase();
 await db.exec(readFileSync("supabase/migrations/20290902184000_action_permissions_email_personal_grants.sql","utf8"));
 await db.exec("ALTER TYPE public.app_role ADD VALUE 'accountant'");
 await db.exec(` ALTER TABLE public.invoices ADD visible_to uuid,ADD source_denied boolean DEFAULT false;
 ALTER TABLE public.quotes ADD visible_to uuid,ADD source_denied boolean DEFAULT false;
 ALTER TABLE public.orders ADD visible_to uuid,ADD source_denied boolean DEFAULT false;
 ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
 GRANT SELECT ON public.invoices,public.quotes,public.orders TO authenticated;
 CREATE POLICY native_invoice_source ON public.invoices FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND(visible_to=auth.uid()OR public.has_role(auth.uid(),'accountant')) AND NOT source_denied);
 CREATE POLICY native_quote_source ON public.quotes FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND visible_to=auth.uid()AND NOT source_denied);
 CREATE POLICY native_order_source ON public.orders FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND visible_to=auth.uid()AND NOT source_denied);
 INSERT INTO public.invoices(id,company_id,visible_to,source_denied)VALUES('${D}','${A}','${U}',false),('${F}','${B}','${U}',false);
 INSERT INTO public.quotes(id,company_id,visible_to,source_denied)VALUES('${M}','${A}','${U}',false);
 ALTER TABLE public.documenti_fiscali ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.documenti_fiscali TO authenticated;
 CREATE POLICY native_fiscal_source ON public.documenti_fiscali FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_view_billing'));
 ALTER POLICY native_company ON public.email_delivery_log USING(public.has_role(auth.uid(),'super_admin'));
 REVOKE SELECT ON public.email_delivery_log FROM authenticated;
 UPDATE public.staff_permissions SET can_view_billing=false,can_view_marketing_email=false WHERE user_id='${U}';
 INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,metadata,template_type) VALUES
 ('${A}','2026-01-02','recipient@example.test','Imported delivery','delivered',jsonb_build_object('invoice_id','${D}'),'invoice_send'),
 ('${A}','2026-01-03','recipient@example.test','Quote delivery','sent',jsonb_build_object('quote_id','${M}','allegati',jsonb_build_array('quote.pdf')),'quote_pdf_semplice'),
 ('${B}','2026-01-04','foreign@example.test','Foreign delivery','sent',jsonb_build_object('invoice_id','${F}'),'invoice_send');`);
 await db.exec(`CREATE TABLE public.scadenze(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,invoice_id uuid,visible_to uuid);
 ALTER TABLE public.scadenze ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.scadenze TO authenticated;
 CREATE POLICY native_installment_source ON public.scadenze FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND visible_to=auth.uid());
 CREATE FUNCTION public.user_can_write_accountant_company(uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;`);
 const collection=readFileSync("supabase/migrations/20281019370000_sedicesimo_controllo.sql","utf8").match(/create or replace function public[.]puo_incassare_fatture[\s\S]*?\$function\$;/i)?.[0];
 if(!collection)throw Error("Native collections predicate missing");await db.exec(collection);
 await db.exec(readFileSync("supabase/migrations/20290902185000_action_permissions_email_document_receipts.sql","utf8"));
 for(const[n,kind]of [[1,"prepare"],[2,"send"],[3,"read"]]as const)await query("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_document_eligible(uuid,uuid,text)'::regprocedure,delegation_check=$2::regprocedure WHERE action_id=$1",[`email_documenti.${n}`,`private.authorization_email_document_${kind}_capacity(uuid,text)`]);
},30_000);
afterAll(async()=>{await db?.close();});
describe("finite native document actions and receipt projections",()=>{
 it("reads only allowed native quote and invoice receipts without billing, marketing or raw log grants",run(async()=>{
  await grant();
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('quote',$1)",[M])).toBe(1);
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('invoice',$1)",[D])).toBe(1);
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('invoice',$1)",[F])).toBe(0);
  expect(await value("SELECT has_table_privilege('authenticated','public.email_delivery_log','SELECT')")).toBe(false);
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_latest(ARRAY['quote','invoice'],ARRAY[$1::uuid,$2::uuid,$3::uuid])",[M,D,F])).toBe(2);
 }));
 it("enforces the actual invoker source RLS inside the log-owner view",run(async()=>{
  await query("UPDATE public.invoices SET source_denied=true WHERE id=$1",[D]);await grant();
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('invoice',$1)",[D])).toBe(0);
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('quote',$1)",[M])).toBe(1);
 }));
 it("does not reinterpret spoofed metadata as a native document receipt",run(async()=>{
  await query("INSERT INTO public.email_delivery_log(company_id,sent_at,recipient,subject,status,metadata,template_type) VALUES($1,now(),'spoof@example.test','spoof','sent',jsonb_build_object('invoice_id',$2::text),'marketing_campaign')",[A,D]);await grant();
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('invoice',$1)",[D])).toBe(1);
 }));
 it("rechecks service commands against the persisted source, company and verified actor",run(async()=>{
  await grant();await as("","service_role");
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",[A,U,D])).toBe(true);
  for(const args of [[B,U,D],[A,U,F],[B,U,F],[A,ADMIN,F],[A,U,M]])expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",args)).toBe(false);
 }));
 it("keeps the existing imported-send path without an added invoice SELECT/billing gate",run(async()=>{
  await query("UPDATE public.invoices SET visible_to=NULL WHERE id=$1",[D]);await as("","service_role");
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2')",[A,U,D])).toBe(true);
  await as();expect(await value("SELECT count(*)::int FROM public.invoices WHERE id=$1",[D])).toBe(0);
 }));
 it("requires a fresh native source for new copy grants, including visible collections installments",run(async()=>{
  await query("UPDATE public.invoices SET visible_to=NULL WHERE id=$1",[D]);
  await query("INSERT INTO public.scadenze(company_id,invoice_id,visible_to) VALUES($1,$2,$3)",[A,D,U]);
  await query("UPDATE public.staff_permissions SET can_view_scadenzario=true WHERE user_id=$1 AND company_id=$2",[U,A]);
  await grant();
  expect(await value("SELECT public.authorization_email_document_visible($1,'invoice',$2)",[A,D])).toBe(true);
  await as("","service_role");
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2')",[A,U,D])).toBe(false);
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",[A,U,D])).toBe(true);
  await db.exec("RESET ROLE");await query("UPDATE public.scadenze SET visible_to=NULL WHERE invoice_id=$1",[D]);
  await as();expect(await value("SELECT public.authorization_email_document_visible($1,'invoice',$2)",[A,D])).toBe(false);
 }));
 it("retains positive accountant MCA delivery, without widening source receipts",run(async()=>{
  await query("UPDATE public.user_roles SET role='accountant' WHERE user_id=$1",[U]);
  await query("INSERT INTO public.multi_company_access VALUES($1,$2,'accountant','active',NULL)",[U,A]);
  await grant();await as("","service_role");
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",[A,U,D])).toBe(true);
  await as();expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('invoice',$1)",[D])).toBe(1);
 }));
 it("revokes receipts and service delivery after a specific deny or role demotion",run(async()=>{
  await grant();await db.exec("RESET ROLE");
  await query("UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,email_documenti.3,decision}','\"deny\"') WHERE user_id=$1 AND company_id=$2",[U,A]);
  await as();expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('quote',$1)",[M])).toBe(0);
  await db.exec("RESET ROLE");await query("UPDATE public.user_roles SET role='customer' WHERE user_id=$1",[U]);await as("","service_role");
  expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",[A,U,D])).toBe(false);
 }));
 it.each(["email_documenti.1","email_documenti.2","email_documenti.3"])("delegates %s through real HR without granting billing",async(id)=>run(async()=>{
  const child="10000000-0000-4000-8000-000000000004";
  await query("INSERT INTO public.profiles(id,company_id) VALUES($1,$2)",[child,A]);await query("INSERT INTO public.user_roles VALUES($1,'company_staff')",[child]);await query("INSERT INTO public.staff_permissions(user_id,company_id,can_view_billing) VALUES($1,$2,false)",[child,A]);
  await query("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",[A,U,child]);
  await query("INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode) VALUES($1,$2,$2,$3,'company','branch')",[A,U,[id]]);await grant([id]);
  expect(await value("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",[A,child,JSON.stringify({[id]:{decision:"allow",scope:"company"}})])).toMatchObject({changed:true});
  await db.exec("RESET ROLE");expect(await value("SELECT can_view_billing FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[child,A])).toBe(false);
  if(id==="email_documenti.3") {
    await query("UPDATE public.quotes SET visible_to=$1 WHERE id=$2",[child,M]);await as(child);
    expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('quote',$1)",[M])).toBe(1);
  } else {
    await as("","service_role");
    expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,$4,true)",[A,child,D,id])).toBe(true);
  }
 })());
 it("retains legacy native history, separate financial readonly and service-only command ACLs",run(async()=>{
  await query("UPDATE public.staff_permissions SET can_view_billing=true WHERE user_id=$1 AND company_id=$2",[U,A]);await as();
  expect(await value("SELECT count(*)::int FROM public.documento_email_storico($1)",[M])).toBe(1);
  await db.exec("RESET ROLE");await grant();await db.exec("RESET ROLE");
  await query("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await as();
  expect(await value("SELECT count(*)::int FROM public.authorization_document_email_history('quote',$1)",[M])).toBe(1);
  expect(await value("SELECT has_function_privilege('authenticated','public.authorization_email_document_check(uuid,uuid,text,uuid,text,boolean)','execute')")).toBe(false);
  await as("","service_role");expect(await value("SELECT public.authorization_email_document_check($1,$2,'invoice',$3,'email_documenti.2',true)",[A,U,D])).toBe(false);
 }));
});
