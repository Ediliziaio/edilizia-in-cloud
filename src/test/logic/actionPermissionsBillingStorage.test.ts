import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingStorageFixture} from "../fixtures/authorizationBillingStorage";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff680000-0000-4000-8000-000000000001",H="ff680000-0000-4000-8000-000000000002",L="ff680000-0000-4000-8000-000000000003";
const XML=`${A}/emesse-importate/original.xml`,PDF=`${A}/${D}/fattura.html`;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false,pn=false)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=$4,action_permissions=$5::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,pn,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const files=async()=>(await q("SELECT name FROM storage.objects ORDER BY name")).rows.map(r=>r.name);
const seed=async()=>{
 await q("INSERT INTO public.invoices(id,company_id,external_xml_url)VALUES($1,$2,$3)",[D,A,"fatture-xml/"+XML]);
 await q("INSERT INTO public.invoice_lines(id,invoice_id,company_id)VALUES($1,$2,$3)",[L,D,A]);
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero)VALUES($1,$2,'fattura','emessa','VISIBLE')",[D,A]);
 await q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-xml',$1),('documenti-fiscali',$2)",[XML,PDF]);
};
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingStorageFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite fiscal artifact storage and whole-original visibility",()=>{
 it("preserves inherited native PDF and original XML reads",run(async()=>{await seed();await policy({},true);expect(await files()).toEqual([PDF,XML].sort());}));
 it("downloads positive9 with generic1 denied without granting generic invoice headers",run(async()=>{
  await seed();await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});
  expect((await q("SELECT id FROM public.invoices")).rows).toEqual([]);expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
  expect(await files()).toEqual([PDF,XML].sort());
 }));
 it("allows inherited artifact export after a positive1 even when legacy coarse billing is absent",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow"});expect(await files()).toEqual([PDF,XML].sort());
 }));
 it("denies new downloads/signing after9 denial while keeping source-authorized headers",run(async()=>{
  await seed();await policy({"can_view_billing.9":"deny"},true);expect(await files()).toEqual([]);
  expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{id:D}]);
 }));
 it("rejects an entire original containing any private line, private body or foreign-tenant body",run(async()=>{
  await seed();await q("UPDATE public.invoice_lines SET source_private=true WHERE id=$1",[L]);await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});expect(await files()).toEqual([PDF]);
  await db.exec("RESET ROLE");await q("UPDATE public.invoice_lines SET source_private=false WHERE id=$1",[L]);await q("INSERT INTO public.invoices(id,company_id,external_xml_url,source_denied)VALUES($1,$2,$3,true)",[H,A,"fatture-xml/"+XML]);await actor();expect(await files()).toEqual([PDF]);
  await db.exec("RESET ROLE");await q("UPDATE public.invoices SET source_denied=false,company_id=$2 WHERE id=$1",[H,B]);await actor();expect(await files()).toEqual([PDF]);
 }));
 it("retains the native ban on an emitted original shared with a received source",run(async()=>{
  await seed();await q("INSERT INTO public.fatture_ricevute(id,company_id,xml_url)VALUES($1,$2,$3)",[H,A,"fatture-xml/"+XML]);await policy({"can_view_billing.9":"allow"});expect(await files()).toEqual([PDF]);
 }));
 it("leaves incoming supplier XML and independent PN reads available after a generic billing denial",run(async()=>{
  await seed();const incoming=`${A}/ricevute/incoming.xml`;await q("INSERT INTO public.fatture_ricevute(id,company_id,xml_url)VALUES($1,$2,$3)",[H,A,incoming]);await q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-xml',$1)",[incoming]);
  await policy({"can_view_billing.1":"deny"},false,true);expect(await files()).toEqual([PDF,incoming].sort());
  // Imported-invoice rows do not inherit PN table RLS in this reduced source
  // schema; the native original remains unavailable, never falsely widened.
 }));
 it("keeps private namespaces and executor memberships closed",run(async()=>{
  await policy({"can_view_billing.9":"allow"});
  expect((await q("SELECT pg_has_role('authenticated','eic_billing_artifact_executor','MEMBER')member,has_function_privilege('authenticated','private.authorization_billing_file_sources(text,text)','EXECUTE')ids,has_schema_privilege('authenticated','fattura_xml_storage_interno','USAGE')internal")).rows).toEqual([{member:false,ids:false,internal:false}]);
 }));
});
