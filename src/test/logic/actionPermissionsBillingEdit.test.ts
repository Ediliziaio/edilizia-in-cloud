import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingEditFixture} from "../fixtures/authorizationBillingEdit";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const D="ff630000-0000-4000-8000-000000000001",OWN="ff630000-0000-4000-8000-000000000002",HIDDEN="ff630000-0000-4000-8000-000000000003",FOREIGN="ff630000-0000-4000-8000-000000000004";
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false)=>{
 await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");
 await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();
};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>,code="42501")=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const seed=async(state="bozza",sdi:string|null=null)=>{
 await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,data_emissione,totale_documento,totale_da_pagare,importo_pagato,sdi_stato,righe,cliente_snapshot) VALUES($1,$2,'fattura',$3,'1/2026','2026-01-03',100,100,0,$4,'[]','{}')",[D,A,state,sdi]);
};
const edit=async(patch:Record<string,unknown>,version=1,company=A)=>(await q("SELECT public.authorization_billing_edit($1,$2,$3,$4) result",[company,D,version,JSON.stringify(patch)])).rows[0].result as {saved:boolean;motivo?:string;document?:Record<string,unknown>};
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingEditFixture(),"groups");await q("INSERT INTO public.orders(id,company_id,source_private) VALUES($1,$4,false),($2,$4,true),($3,$5,false)",[OWN,HIDDEN,FOREIGN,A,B]);},30_000);
afterAll(async()=>{await db?.close();});
describe("finite fiscal content editing retains native state and concurrency",()=>{
 it("keeps explicit Save of an unchanged draft without inventing a required content change",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.3":"allow"});
  expect(await edit({})).toMatchObject({saved:true,document:{version:2,stato:"bozza"}});
 }));
 it("edits a real draft with create/emit/delete denied and no broad billing flag",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.2":"deny","can_view_billing.3":"allow","can_view_billing.4":"deny","can_view_billing.8":"deny"});
  expect(await edit({note_documento:"Saved",iva_totale:22})).toMatchObject({saved:true,document:{note_documento:"Saved",iva_totale:22,version:2,stato:"bozza"}});
  expect((await q("UPDATE public.documenti_fiscali SET note_documento='Raw forged edit' WHERE id=$1 RETURNING id",[D])).rows).toEqual([]);
 }));
 it("blocks direct REST content changes and both native aliases after saved denial",run(async()=>{
  await seed();await policy({"can_view_billing.3":"deny"},true);
  await rejected(()=>q("UPDATE public.documenti_fiscali SET note_documento='Denied' WHERE id=$1",[D]));
  for(const name of ["private.commercial_raw_rpc_600538","private.commercial_rls_rpc_600538"]){
   if(name.includes("_raw_"))await db.exec("RESET ROLE");else await actor();
   await rejected(()=>q(`SELECT ${name}($1,'{"note_documento":"Denied"}')`,[D]));
  }
 }));
 it("preserves source payment locks and native bookkeeping independently from billing editing",run(async()=>{
  await seed("emessa");await policy({"can_view_billing.3":"deny"},true);
  expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1 FOR UPDATE",[D])).rows).toEqual([{id:D}]);
  // The actual source command executes as its native owner, with the same JWT.
  await db.exec("RESET ROLE");await q("UPDATE public.documenti_fiscali SET importo_pagato=25,pagato_at=now(),stato='parzialmente_pagata' WHERE id=$1",[D]);
  expect((await q("SELECT importo_pagato,stato FROM public.documenti_fiscali WHERE id=$1",[D])).rows).toEqual([{importo_pagato:"25",stato:"parzialmente_pagata"}]);
 }));
 it("keeps SampleTenant's native correction of issued but unsent fiscal content",run(async()=>{
  await seed("emessa");await policy({"can_view_billing.1":"allow","can_view_billing.3":"allow"});
  expect(await edit({note_documento:"Issued correction",totale_documento:125,totale_da_pagare:125})).toMatchObject({saved:true,document:{stato:"emessa",numero:"1/2026",totale_da_pagare:125}});
  const refusal=await edit({data_emissione:"2026-02-01"},2);expect(refusal.saved).toBe(false);expect(refusal.motivo).toContain("data_emissione");
  await db.exec("RESET ROLE");expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali_storico WHERE documento_id=$1 AND esito='rifiutata'",[D])).rows).toEqual([{n:1}]);
 }));
 it("does not rewrite content of a transmitted invoice or falsify fiscal state through an edit grant",run(async()=>{
  await seed("emessa","RC");await policy({"can_view_billing.1":"allow","can_view_billing.3":"allow"});
  expect(await edit({totale_documento:999})).toMatchObject({saved:false});
  await rejected(()=>edit({stato:"emessa"}));
  for(const patch of [{numero:"999"},{importo_pagato:100},{sdi_stato:"NS"},{company_id:B}])await rejected(()=>edit(patch),"22023");
 }));
 it("rejects stale versions, foreign or hidden NEW sources without changing the existing row",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.3":"allow"});
  await rejected(()=>edit({note_documento:"Stale"},2),"PT409");await rejected(()=>edit({note_documento:"Foreign"},1,B));
  for(const id of [HIDDEN,FOREIGN])await rejected(()=>edit({ordine_id:id}));
  expect(await edit({ordine_id:OWN})).toMatchObject({saved:true,document:{ordine_id:OWN,version:2}});
 }));
 it("refuses readonly/revoked editing and exposes no executor or native body",run(async()=>{
  await seed();await policy({"can_view_billing.1":"allow","can_view_billing.3":"allow"});
  await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await actor();await rejected(()=>edit({note_documento:"Readonly"}));
  expect((await q("SELECT pg_has_role('authenticated','eic_billing_edit_executor','MEMBER') member,has_function_privilege('authenticated','private.authorization_billing_edit_native(uuid,jsonb)','EXECUTE') native,has_function_privilege('anon','public.authorization_billing_edit(uuid,uuid,bigint,jsonb)','EXECUTE') anonymous")).rows).toEqual([{member:false,native:false,anonymous:false}]);
 }));
});
