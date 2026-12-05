import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingDeleteFixture} from "../fixtures/authorizationBillingDelete";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff660000-0000-4000-8000-000000000001",H="ff660000-0000-4000-8000-000000000002";
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>,code="42501")=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const seed=async(state="bozza",number="Bozza TEST",progressive=1)=>{
 await q("INSERT INTO public.anagrafica_azienda(company_id,ragione_sociale,anno_corrente_fattura,ultimo_numero_fattura)VALUES($1,'Synthetic issuer',2026,3)",[A]);
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,totale_documento,totale_da_pagare,importo_pagato)VALUES($1,$2,'fattura',$3,$4,$5,2026,'2026-01-03',100,100,0)",[D,A,state,number,progressive]);
};
const action8={"can_view_billing.1":"allow","can_view_billing.3":"deny","can_view_billing.8":"allow"};
const action3={"can_view_billing.1":"allow","can_view_billing.3":"allow","can_view_billing.8":"deny"};
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingDeleteFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite fiscal deletion and native archival rules",()=>{
 it("deletes a numbered draft with8 without borrowing editing and preserves the highest hidden number",run(async()=>{
  await seed("bozza","3",3);
  await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,source_denied)VALUES($1,$2,'fattura','emessa','PRIVATE-2',2,2026,true)",[H,A]);
  await policy(action8);
  expect((await q("SELECT public.authorization_billing_delete_draft($1,$2)result",[A,D])).rows[0].result).toHaveProperty("numero_liberato",true);
  expect((await q("SELECT stato,deleted_at IS NOT NULL deleted,numero LIKE 'Bozza %' placeholder FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"annullata",deleted:true,placeholder:true}]);
  expect((await q("SELECT public.authorization_billing_delete_draft($1,$2)result",[A,D])).rows[0].result).toHaveProperty("already_deleted",true);
  await db.exec("RESET ROLE");expect((await q("SELECT ultimo_numero_fattura FROM public.anagrafica_azienda WHERE company_id=$1",[A])).rows).toEqual([{ultimo_numero_fattura:"2"}]);
 }));
 it("never turns draft deletion8 into annulment of an issued invoice",run(async()=>{
  await seed("emessa","3",3);await policy(action8,true);
  await rejected(()=>q("SELECT public.authorization_billing_delete_draft($1,$2)",[A,D]));
  await rejected(()=>q("SELECT public.authorization_billing_annul_issued($1,$2)",[A,D]));
  await rejected(()=>q("UPDATE public.documenti_fiscali SET stato='annullata',deleted_at=now()WHERE id=$1",[D]));
 }));
 it("retains Vulcano's native issued-but-never-delivered annulment and restoration through editing3",run(async()=>{
  await seed("emessa","3",3);await policy(action3);
  expect((await q("SELECT public.authorization_billing_annul_issued($1,$2)result",[A,D])).rows[0].result).toHaveProperty("era_emessa",true);
  await q("SELECT public.authorization_billing_restore($1,$2)",[A,D]);
  expect((await q("SELECT stato,deleted_at FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"bozza",deleted_at:null}]);
 }));
 it("checks hidden bank or accounting evidence before annulment and rolls back its number/counter",run(async()=>{
  await seed("emessa","3",3);await q("INSERT INTO public.archivio_sostitutivo(documento_id)VALUES($1)",[D]);await policy(action3);
  expect((await q("SELECT has_table_privilege('authenticated','public.archivio_sostitutivo','SELECT')allowed")).rows).toEqual([{allowed:false}]);
  await rejected(()=>q("SELECT public.authorization_billing_annul_issued($1,$2)",[A,D]),"22023");
  expect((await q("SELECT stato,numero,deleted_at FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"emessa",numero:"3",deleted_at:null}]);
  await db.exec("RESET ROLE");expect((await q("SELECT ultimo_numero_fattura FROM public.anagrafica_azienda WHERE company_id=$1",[A])).rows).toEqual([{ultimo_numero_fattura:"3"}]);
 }));
 it("keeps actual sent-email and payment evidence as native fiscal refusal",run(async()=>{
  await seed("emessa","3",3);await q("INSERT INTO public.email_delivery_log(company_id,template_type,metadata,status)VALUES($1,'documento_send',jsonb_build_object('documento_id',$2::text),'sent')",[A,D]);await policy(action3);
  await rejected(()=>q("SELECT public.authorization_billing_annul_issued($1,$2)",[A,D]),"22023");
  await db.exec("RESET ROLE");await q("DELETE FROM public.email_delivery_log");await q("UPDATE public.documenti_fiscali SET importo_pagato=25 WHERE id=$1",[D]);await actor();
  await rejected(()=>q("SELECT public.authorization_billing_annul_issued($1,$2)",[A,D]),"22023");
 }));
 it("requires3 for restore, and refuses restoring a numbered archived fiscal invoice",run(async()=>{
  await seed();await policy(action8);await q("SELECT public.authorization_billing_delete_draft($1,$2)",[A,D]);
  await rejected(()=>q("SELECT public.authorization_billing_restore($1,$2)",[A,D]));
  await db.exec("RESET ROLE");await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,deleted_at)VALUES($1,$2,'fattura','annullata','ARCHIVED-2',now())",[H,A]);await policy(action3);
  await rejected(()=>q("SELECT public.authorization_billing_restore($1,$2)",[A,H]),"22023");
 }));
 it("guards the old native commands and raw REST without changing inherited legacy behavior",run(async()=>{
  await seed();await policy({"can_view_billing.8":"deny"},true);
  await rejected(()=>q("SELECT private.commercial_rls_rpc_774742($1)",[D]));
  await db.exec("RESET ROLE");await rejected(()=>q("SELECT private.commercial_raw_rpc_774742($1)",[D]));await actor();
  await rejected(()=>q("DELETE FROM public.documenti_fiscali WHERE id=$1 RETURNING id",[D]));
  await rejected(()=>q("UPDATE public.documenti_fiscali SET deleted_at=now(),stato='annullata'WHERE id=$1",[D]));
  await policy({},true);await q("SELECT public.authorization_billing_delete_draft($1,$2)",[A,D]);
  expect((await q("SELECT stato FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"annullata"}]);
 }));
 it("guards the native SDI state transitions independently from editing and preserves payment callbacks",run(async()=>{
  await seed("emessa","3",3);await policy({"can_view_billing.5":"deny","can_view_billing.6":"deny"},true);
  await rejected(()=>q("UPDATE public.documenti_fiscali SET stato='in_invio'WHERE id=$1",[D]));
  await q("UPDATE public.documenti_fiscali SET importo_pagato=25 WHERE id=$1",[D]);
  expect((await q("SELECT importo_pagato FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{importo_pagato:"25"}]);
  await policy({"can_view_billing.1":"allow","can_view_billing.3":"deny","can_view_billing.5":"allow","can_view_billing.6":"deny"},true);
  await q("UPDATE public.documenti_fiscali SET stato='in_invio'WHERE id=$1",[D]);
  await rejected(()=>q("UPDATE public.documenti_fiscali SET stato='emessa'WHERE id=$1",[D]));
  await policy({"can_view_billing.1":"allow","can_view_billing.3":"deny","can_view_billing.5":"deny","can_view_billing.6":"allow"},true);
  await q("UPDATE public.documenti_fiscali SET stato='emessa'WHERE id=$1",[D]);
  expect((await q("SELECT stato,importo_pagato FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{stato:"emessa",importo_pagato:"25"}]);
 }));
 it("rejects foreign and hidden sources and closes all owner-only counter/evidence dependencies",run(async()=>{
  await seed();await policy(action8);await rejected(()=>q("SELECT public.authorization_billing_delete_draft($1,$2)",[B,D]));
  await db.exec("RESET ROLE");await q("UPDATE public.documenti_fiscali SET source_denied=true WHERE id=$1",[D]);await actor();await rejected(()=>q("SELECT public.authorization_billing_delete_draft($1,$2)",[A,D]));
  expect((await q("SELECT pg_has_role('authenticated','eic_billing_delete_executor','MEMBER')member,has_function_privilege('authenticated','private.authorization_billing_release_number_native(public.documenti_fiscali)','EXECUTE')counter,has_function_privilege('authenticated','private.authorization_billing_annul_links_native(uuid)','EXECUTE')links")).rows).toEqual([{member:false,counter:false,links:false}]);
 }));
});
