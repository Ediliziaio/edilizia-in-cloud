import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingAttachmentsFixture} from "../fixtures/authorizationBillingAttachments";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff6a0000-0000-4000-8000-000000000001",H="ff6a0000-0000-4000-8000-000000000002",F="ff6a0000-0000-4000-8000-000000000003";
const path=`${A}/documento_fiscale/${D}/file.pdf`,hidden=`${A}/documento_fiscale/${H}/file.pdf`;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const allow={"can_view_billing.1":"allow","can_view_billing.3":"allow","can_view_billing.9":"allow"};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>)=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code:"42501"});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const seed=async()=>{
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,source_denied)VALUES($1,$3,'fattura','bozza','Bozza visible',false),($2,$3,'fattura','bozza','Bozza private',true)",[D,H,A]);
};
const add=()=>q("INSERT INTO public.fattura_allegati(id,company_id,documento_fiscale_id,storage_path,created_by)VALUES($1,$2,$3,$4,$5)",[F,A,D,path,U]);
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingAttachmentsFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite fiscal attachments share parent editing and artifact authority",()=>{
 it("uploads, links, reads, changes and removes an actual attachment under3 with legacy billing false",run(async()=>{
  await seed();await policy(allow);await q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-allegati',$1)",[path]);await add();
  expect((await q("SELECT id FROM public.fattura_allegati")).rows).toEqual([{id:F}]);expect((await q("SELECT name FROM storage.objects")).rows).toEqual([{name:path}]);
  await q("UPDATE public.fattura_allegati SET tipo='contratto'WHERE id=$1",[F]);await q("DELETE FROM public.fattura_allegati WHERE id=$1",[F]);await q("DELETE FROM storage.objects WHERE name=$1",[path]);
  expect((await q("SELECT count(*)::int n FROM storage.objects")).rows).toEqual([{n:0}]);
 }));
 it("denies3 on both the legacy metadata path and storage before any write",run(async()=>{
  await seed();await policy({...allow,"can_view_billing.3":"deny"},true);await rejected(()=>add());await rejected(()=>q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-allegati',$1)",[path]));
 }));
 it("denies9 downloads without removing readable file metadata or editing3",run(async()=>{
  await seed();await policy({...allow,"can_view_billing.9":"deny"});await q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-allegati',$1)",[path]);await add();
  expect((await q("SELECT id FROM public.fattura_allegati")).rows).toEqual([{id:F}]);expect((await q("SELECT name FROM storage.objects")).rows).toEqual([]);
 }));
 it("allows9-only artifact reading without generic headers and refuses a private encoded parent or a forged metadata pointer",run(async()=>{
  await seed();await q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-allegati',$1),('fatture-allegati',$2)",[path,hidden]);await add();
  await policy({"can_view_billing.1":"deny","can_view_billing.9":"allow"});expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);expect((await q("SELECT name FROM storage.objects ORDER BY name")).rows).toEqual([{name:path}]);
  await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',true)");await q("UPDATE public.fattura_allegati SET storage_path=$1 WHERE id=$2",[hidden,F]);await actor();expect((await q("SELECT name FROM storage.objects ORDER BY name")).rows).toEqual([{name:path}]);
 }));
 it("keeps the native tenant validator and closes raw writes to a foreign or private parent",run(async()=>{
  await seed();await policy(allow);await rejected(()=>q("INSERT INTO storage.objects(bucket_id,name)VALUES('fatture-allegati',$1)",[hidden]));
  await rejected(()=>q("INSERT INTO public.fattura_allegati(company_id,documento_fiscale_id,storage_path,created_by)VALUES($1,$2,$3,$4)",[B,D,`${B}/documento_fiscale/${D}/forged.pdf`,U]));
 }));
 it("preserves unrelated financial-source attachment records when only billing3 is denied",run(async()=>{
  await seed();await q("INSERT INTO public.fattura_allegati(id,company_id,company_cost_id,storage_path,created_by)VALUES($1,$2,$3,$4,$5)",[F,A,D,`${A}/company_cost/${D}/file.pdf`,U]);await policy({"can_view_billing.3":"deny"},true);
  expect((await q("SELECT id FROM public.fattura_allegati")).rows).toEqual([{id:F}]);await q("UPDATE public.fattura_allegati SET tipo='contabile_pagamento' WHERE id=$1",[F]);
 }));
 it("authorizes SDI5 independently of export9 but refuses selected private attachment sources",run(async()=>{
  await seed();await policy({...allow,"can_view_billing.5":"allow","can_view_billing.9":"deny"});await add();await q("UPDATE public.fattura_allegati SET includi_nell_invio=true WHERE id=$1",[F]);
  expect((await q("SELECT public.authorization_billing_document_check($1,$2,'can_view_billing.5')allowed",[A,D])).rows).toEqual([{allowed:true}]);
  await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',true)");await q("UPDATE public.fattura_allegati SET source_denied=true WHERE id=$1",[F]);await actor();
  expect((await q("SELECT public.authorization_billing_document_check($1,$2,'can_view_billing.5')allowed",[A,D])).rows).toEqual([{allowed:false}]);
 }));
});
