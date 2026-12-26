import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingArtifactsFixture} from "../fixtures/authorizationBillingArtifacts";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
const OWN="ff600000-0000-4000-8000-000000000001",HIDDEN="ff600000-0000-4000-8000-000000000002",FOREIGN="ff600000-0000-4000-8000-000000000003",PENDING="ff600000-0000-4000-8000-000000000004";
let db:LedgerTestDatabase;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false,source=false)=>{
 await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_billing.%'");
 await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=$4,action_permissions=$5::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,source,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();
};
const check=(action:string,id=OWN,company=A)=>q("SELECT public.authorization_billing_document_check($1,$2,$3) allowed",[company,id,action]);
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
beforeAll(async()=>{
 db=await ledgerTestDatabase(authorizationBillingArtifactsFixture(),"groups");
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,source_denied) VALUES($1,$4,'fattura','emessa',false),($2,$4,'fattura','emessa',true),($3,$5,'fattura','emessa',false),($6,$4,'fattura','in_invio',false)",[OWN,HIDDEN,FOREIGN,A,B,PENDING]);
 await q("INSERT INTO public.invoices(id,company_id,source_denied) VALUES($1,$4,false),($2,$4,true),($3,$5,false)",[OWN,HIDDEN,FOREIGN,A,B]);
 await q("UPDATE public.staff_permissions SET can_view_prima_nota=false,can_view_billing=true WHERE user_id=$1 AND company_id=$2",[U,A]);
},30_000);
afterAll(async()=>{await db?.close();});
describe("fiscal consultation and endpoint checks retain native source access",()=>{
 it("preserves every inherited native row and signals no endpoint overlay",run(async()=>{
  await actor();expect((await q("SELECT public.authorization_billing_context() context")).rows).toEqual([{context:{}}]);
  expect((await q("SELECT id FROM public.documenti_fiscali ORDER BY id")).rows).toEqual([{id:OWN},{id:HIDDEN},{id:PENDING}]);
  expect((await q("SELECT id FROM public.invoices ORDER BY id")).rows).toEqual([{id:OWN}]);
  expect((await check("can_view_billing.9")).rows).toEqual([{allowed:null}]);
 }));
 it("denies generic consultation when no independent source authorizes it",run(async()=>{
  await policy({"can_view_billing.1":"deny"},true);
  expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
  expect((await q("SELECT id FROM public.invoices")).rows).toEqual([]);
  expect((await check("can_view_billing.9")).rows).toEqual([{allowed:false}]);
 }));
 it("preserves PN/payment source consultation and inherited exports after a billing read denial",run(async()=>{
  await policy({"can_view_billing.1":"deny"},true,true);
  expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[OWN])).rows).toEqual([{id:OWN}]);
  expect((await q("SELECT id FROM public.invoices WHERE id=$1",[OWN])).rows).toEqual([{id:OWN}]);
  expect((await check("can_view_billing.9")).rows).toEqual([{allowed:true}]);
 }));
 it("grants generic read independently but preserves private and foreign source boundaries",run(async()=>{
  await policy({"can_view_billing.1":"allow"});
  expect((await q("SELECT id FROM public.documenti_fiscali ORDER BY id")).rows).toEqual([{id:OWN},{id:PENDING}]);
  expect((await q("SELECT id FROM public.invoices ORDER BY id")).rows).toEqual([{id:OWN}]);
  expect((await check("can_view_billing.9",HIDDEN)).rows).toEqual([{allowed:false}]);
  expect((await check("can_view_billing.9",FOREIGN,B)).rows).toEqual([{allowed:null}]);
 }));
 it("checks send and recovery independently while normal status refresh remains consultation",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.5":"allow","can_view_billing.6":"deny"});
  expect((await check("can_view_billing.5")).rows).toEqual([{allowed:true}]);
  expect((await check("can_view_billing.6",PENDING)).rows).toEqual([{allowed:false}]);
  expect((await check("can_view_billing.6",OWN)).rows).toEqual([{allowed:true}]);
  await policy({"can_view_billing.1":"allow","can_view_billing.5":"deny","can_view_billing.6":"allow"});
  expect((await check("can_view_billing.5")).rows).toEqual([{allowed:false}]);
  expect((await check("can_view_billing.6",PENDING)).rows).toEqual([{allowed:true}]);
 }));
 it("denies export without removing the native source row",run(async()=>{
  await policy({"can_view_billing.9":"deny"},false,true);
  expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[OWN])).rows).toEqual([{id:OWN}]);
  expect((await check("can_view_billing.9")).rows).toEqual([{allowed:false}]);
 }));
 it("does not give a read-only or blocked actor fiscal mutation authority",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.5":"allow","can_view_billing.6":"allow"});
  await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await actor();
  expect((await check("can_view_billing.5")).rows).toEqual([{allowed:false}]);
  await db.exec("RESET ROLE");await q("UPDATE public.profiles SET is_blocked=true WHERE id=$1",[U]);await actor();
  expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
 }));
 it("exposes no native mutation or anonymous endpoint",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.5":"allow"});
  expect((await q("SELECT public.puo_gestire_documento_fiscale($1,'fattura') allowed",[A])).rows).toEqual([{allowed:false}]);
  expect((await check("can_view_billing.2")).rows).toEqual([{allowed:false}]);
  expect((await q("SELECT has_function_privilege('anon','public.authorization_billing_document_check(uuid,uuid,text)','EXECUTE') allowed")).rows).toEqual([{allowed:false}]);
 }));
});
