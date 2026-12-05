import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingArtifactsFixture} from "../fixtures/authorizationBillingArtifacts";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff670000-0000-4000-8000-000000000001",H="ff670000-0000-4000-8000-000000000002",O="ff670000-0000-4000-8000-000000000003";
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async(role="authenticated")=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[role==="authenticated"?U:""]);await db.exec(`SET LOCAL ROLE ${role}`);};
const policy=async(rules:Record<string,string>,billing=false)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>)=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code:"42501"});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const check=async(kind="fiscal",native=false,upload=false,company=A)=>(await q("SELECT public.authorization_billing_export_check($1,$2,$3,$4,$5,$6)allowed",[company,U,kind,D,native,upload])).rows[0].allowed;
const seed=async()=>{
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,data_emissione,cliente_snapshot)VALUES($1,$3,'fattura','emessa','VISIBLE-1','2026-01-03','{\"ragione_sociale\":\"Synthetic customer\"}'),($2,$3,'fattura','emessa','PRIVATE-2','2026-01-03','{\"ragione_sociale\":\"Synthetic customer\"}')",[D,H,A]);
 await q("INSERT INTO public.orders(id,company_id,source_private)VALUES($1,$2,true)",[O,A]);
 await q("UPDATE public.documenti_fiscali SET ordine_id=$2 WHERE id=$1",[H,O]);
};
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingArtifactsFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite fiscal artifact and service readers",()=>{
 it("exports with9 independently of generic1 without revealing a header through normal REST",run(async()=>{
  await seed();await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});
  expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
  await actor("service_role");expect(await check()).toBe(true);
 }));
 it("reads actual imported lines with positive1 while every native line policy remains and coarse billing is false",run(async()=>{
  await seed();await q("INSERT INTO public.invoices(id,company_id,invoice_number)VALUES($1,$2,'Imported')",[D,A]);await q("INSERT INTO public.invoice_lines(id,invoice_id,company_id)VALUES($1,$2,$3)",[H,D,A]);
  await policy({"can_view_billing.1":"allow"});expect((await q("SELECT id FROM public.invoice_lines")).rows).toEqual([{id:H}]);
  await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});expect((await q("SELECT id FROM public.invoice_lines")).rows).toEqual([]);
 }));
 it("denies9 even with native PDF authority and keeps the read1 document available",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.9":"deny"});
  expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{id:D}]);
  await actor("service_role");expect(await check("fiscal",true)).toBe(false);
 }));
 it("preserves each inherited endpoint's membership/collection outcome instead of imposing generic billing",run(async()=>{
  await seed();await policy({"can_view_billing.3":"deny"});await actor("service_role");
  expect(await check("invoice",true)).toBe(null);expect(await check("invoice",false)).toBe(null);
  expect(await check("fiscal",true,false,B)).toBe(false);
 }));
 it("requires all Italian fiscal order links and allocations, including private and foreign-tenant allocations",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.9":"allow"});
  expect((await q("SELECT id FROM public.documenti_fiscali ORDER BY id")).rows).toEqual([{id:D}]);
  await actor("postgres");await q("UPDATE public.documenti_fiscali SET ordine_id=$2 WHERE id=$1",[D,O]);await actor("service_role");expect(await check()).toBe(false);
  await actor("postgres");await q("UPDATE public.documenti_fiscali SET ordine_id=NULL WHERE id=$1",[D]);await q("INSERT INTO private.fattura_commessa_quote(company_id,fattura_id,ordine_id)VALUES($1,$2,$3)",[B,D,O]);await actor("service_role");expect(await check()).toBe(false);
 }));
 it("refuses an imported PDF with any private line or a credit note whose actual parent is private",run(async()=>{
  await seed();await q("INSERT INTO public.invoices(id,company_id,invoice_number)VALUES($1,$2,'Imported')",[D,A]);
  await q("INSERT INTO public.invoice_lines(id,company_id,invoice_id,source_private)VALUES($1,$2,$3,true)",[H,A,D]);
  await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});await actor("service_role");expect(await check("invoice",true)).toBe(false);
  await actor("postgres");await q("UPDATE public.documenti_fiscali SET documento_correlato_id=$2 WHERE id=$1",[D,H]);await actor("service_role");expect(await check()).toBe(false);
 }));
 it("requires editing3 to persist an artifact even when exporting9 is allowed",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.9":"allow","can_view_billing.3":"deny"});await actor("service_role");expect(await check("fiscal",false,true)).toBe(false);
  await policy({"can_view_billing.1":"allow","can_view_billing.9":"allow","can_view_billing.3":"allow"});await actor("service_role");expect(await check("fiscal",false,true)).toBe(true);
  await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await actor("service_role");expect(await check("fiscal",false,true)).toBe(false);expect(await check()).toBe(true);
 }));
 it("lets the verified WA actor read positive1 without a stale coarse grant and filters the whole native source graph",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow"});await actor("service_role");
  expect((await q("SELECT public.authorization_billing_whatsapp_allowed($1,$2)allowed",[A,U])).rows).toEqual([{allowed:true}]);
  const rows=(await q("SELECT public.authorization_billing_whatsapp_invoices($1,$2,'Synthetic')result",[A,U])).rows[0].result;
  expect(rows).toMatchObject({actor:U,company:A,invoices:[{id:D,numero:"VISIBLE-1"}]});
  await policy({"can_view_billing.1":"deny"},true);await actor("service_role");await rejected(()=>q("SELECT public.authorization_billing_whatsapp_invoices($1,$2,'Synthetic')",[A,U]));
  expect((await q("SELECT public.authorization_billing_whatsapp_allowed($1,$2)allowed",[A,U])).rows).toEqual([{allowed:false}]);
 }));
 it("closes service actor parameters to authenticated callers and rejects foreign companies/blocked actors",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.9":"allow"});
  await rejected(()=>check());await rejected(()=>q("SELECT public.authorization_billing_whatsapp_invoices($1,$2,'Synthetic')",[A,U]));
  await actor("service_role");expect(await check("fiscal",false,false,B)).toBe(false);
  await db.exec("RESET ROLE");await q("UPDATE public.profiles SET is_blocked=true WHERE id=$1",[U]);await actor("service_role");expect(await check()).toBe(false);
 }));
});
