import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingEmitFixture} from "../fixtures/authorizationBillingEmit";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff640000-0000-4000-8000-000000000001",OTHER="ff640000-0000-4000-8000-000000000002",DDT="ff640000-0000-4000-8000-000000000003";
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const allow={"can_view_billing.1":"allow","can_view_billing.2":"deny","can_view_billing.3":"deny","can_view_billing.4":"allow","can_view_billing.8":"deny"};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>,code="42501")=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const seed=async()=>{
 await q("INSERT INTO public.anagrafica_azienda(company_id,ragione_sociale) VALUES($1,'Synthetic issuer')",[A]);
 await q(`INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,data_emissione,totale_documento,totale_da_pagare,importo_pagato,righe,cliente_snapshot)
 VALUES($1,$2,'fattura','bozza','Bozza TEST','2026-01-01',100,100,0,'[{"descrizione":"Native service","quantita":1,"prezzo_unitario":100}]','{"ragione_sociale":"Native customer"}')`,[D,A]);
};
const emit=async(date:string|null="2026-01-03",company=A)=>(await q("SELECT public.authorization_billing_emit($1,$2,$3) result",[company,D,date])).rows[0].result;
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingEmitFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite native fiscal emission and numbering",()=>{
 it("emits with4 while create/edit/delete remain denied, using actual fiscal version and counter bodies",run(async()=>{
  await seed();await policy(allow);expect(await emit()).toHaveProperty("id",D);
  expect((await q("SELECT stato,numero_progressivo,anno,data_emissione::text FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"emessa",numero_progressivo:"1",anno:"2026",data_emissione:"2026-01-03"}]);
  expect((await q("UPDATE public.anagrafica_azienda SET ultimo_numero_fattura=999 WHERE company_id=$1 RETURNING company_id",[A])).rows).toEqual([]);
 }));
 it("reserves around an invisible invoice in the same native numbering series",run(async()=>{
  await seed();await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,source_denied) VALUES($1,$2,'fattura','emessa','PRIVATE-1',1,2026,'2026-01-01',true)",[OTHER,A]);
  await policy(allow);expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[OTHER])).rows).toEqual([]);await emit();
  expect((await q("SELECT numero_progressivo FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{numero_progressivo:"2"}]);
 }));
 it("checks the complete fiscal chronology without leaking the hidden invoice and rolls back date/counter/number",run(async()=>{
  await seed();await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,source_denied) VALUES($1,$2,'fattura','emessa','PRIVATE-NUMBER',1,2026,'2026-02-01',true)",[OTHER,A]);
  await policy(allow);await rejected(()=>emit(),"22023");
  expect((await q("SELECT stato,numero,version FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"bozza",numero:"Bozza TEST",version:"1"}]);
  await db.exec("RESET ROLE");expect((await q("SELECT ultimo_numero_fattura FROM public.anagrafica_azienda WHERE company_id=$1",[A])).rows).toEqual([{ultimo_numero_fattura:"0"}]);
 }));
 it("keeps native missing-lines and future-date refusals atomic",run(async()=>{
  await seed();await q("UPDATE public.documenti_fiscali SET righe='[]' WHERE id=$1",[D]);await policy(allow);
  await rejected(()=>emit(),"22023");await rejected(()=>emit("2099-01-01"),"22023");
  expect((await q("SELECT numero,stato FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{numero:"Bozza TEST",stato:"bozza"}]);
 }));
 it("denies the existing raw and invoker aliases and date entrypoints before a fiscal write",run(async()=>{
  await seed();await policy({"can_view_billing.4":"deny"},true);
  for(const name of ["private.commercial_raw_rpc_728597","private.commercial_rls_rpc_728597"]){if(name.includes("_raw_"))await db.exec("RESET ROLE");else await actor();await rejected(()=>q(`SELECT ${name}($1)`,[D]));}
  await actor();await rejected(()=>q("SELECT public.documento_emetti_in_data($1,'2026-01-03')",[D]));await rejected(()=>q("SELECT public.documento_emetti_oggi($1)",[D]));
 }));
 it("requires native DDT source management independently and updates an authorized DDT only on successful emission",run(async()=>{
  await seed();await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,ddt_fattura_id,ddt_fatturato) VALUES($1,$2,'ddt','bozza','DDT-1',$3,false)",[DDT,A,D]);
  await q("UPDATE public.staff_permissions SET can_edit_orders=false,can_view_warehouse=false WHERE user_id=$1 AND company_id=$2",[U,A]);
  await policy(allow);await rejected(()=>emit());
  await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET can_view_warehouse=true WHERE user_id=$1 AND company_id=$2",[U,A]);await actor();await emit();
  expect((await q("SELECT ddt_fatturato FROM public.documenti_fiscali WHERE id=$1",[DDT])).rows).toEqual([{ddt_fatturato:true}]);
 }));
 it("keeps manual draft numbering under edit3 and closed to an emission-only grant",run(async()=>{
  await seed();await policy(allow);await rejected(()=>q("SELECT public.authorization_billing_assign_number($1,$2,7)",[A,D]));
  await policy({...allow,"can_view_billing.3":"allow","can_view_billing.4":"deny"});await q("SELECT public.authorization_billing_assign_number($1,$2,7)",[A,D]);
  expect((await q("SELECT stato,numero_progressivo FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"bozza",numero_progressivo:"7"}]);
 }));
 it("rejects foreign/hidden targets and exposes no raw allocator, credit aggregate or executor role",run(async()=>{
  await seed();await policy(allow);await rejected(()=>emit("2026-01-03",B));
  await db.exec("RESET ROLE");await q("UPDATE public.documenti_fiscali SET source_denied=true WHERE id=$1",[D]);await actor();await rejected(()=>emit());
  expect((await q("SELECT pg_has_role('authenticated','eic_billing_emit_executor','MEMBER') member,has_function_privilege('authenticated','private.authorization_billing_number_native(uuid,text,integer,integer,uuid)','EXECUTE') allocator,has_function_privilege('authenticated','private.authorization_ledger_credit_native(uuid)','EXECUTE') credit")).rows).toEqual([{member:false,allocator:false,credit:false}]);
 }));
});
