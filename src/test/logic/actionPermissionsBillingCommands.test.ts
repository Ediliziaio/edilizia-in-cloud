import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingCommandsFixture} from "../fixtures/authorizationBillingCommands";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
const OWN="ff620000-0000-4000-8000-000000000001",HIDDEN="ff620000-0000-4000-8000-000000000002",FOREIGN="ff620000-0000-4000-8000-000000000003",REQUEST="ff620000-0000-4000-8000-000000000004";
let db:LedgerTestDatabase;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>,billing=false)=>{
 await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");
 await q("UPDATE public.staff_permissions SET can_view_billing=$3,can_view_prima_nota=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,billing,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();
};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>,code="42501")=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const payload:Record<string,unknown>={tipo:"fattura",cliente_snapshot:{ragione_sociale:"Synthetic client"},righe:[],totale_documento:122,totale_da_pagare:122,imponibile_totale:100,iva_totale:22};
const create=async(data:Record<string,unknown>=payload,company=A,origin:string|null=null,request:string|null=null)=>(await q("SELECT public.authorization_billing_create($1,$2,$3,$4) result",[company,JSON.stringify(data),origin,request])).rows[0].result as {id:string;riutilizzata?:boolean};
beforeAll(async()=>{
 db=await ledgerTestDatabase(authorizationBillingCommandsFixture(),"groups");
 await q("INSERT INTO public.orders(id,company_id,source_private) VALUES($1,$4,false),($2,$4,true),($3,$5,false)",[OWN,HIDDEN,FOREIGN,A,B]);
},30_000);
afterAll(async()=>{await db?.close();});
describe("finite native fiscal draft and credit construction",()=>{
 it("creates a real native draft with edit/emit/delete denied and no broad billing flag",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow","can_view_billing.3":"deny","can_view_billing.4":"deny","can_view_billing.8":"deny"});
  const made=await create();expect(made.id).toBeTruthy();
  expect((await q("SELECT tipo,stato,numero_progressivo,totale_documento,iva_totale FROM public.documenti_fiscali WHERE id=$1",[made.id])).rows[0]).toMatchObject({tipo:"fattura",stato:"bozza",numero_progressivo:"0",totale_documento:"122",iva_totale:"22"});
  expect((await q("SELECT ragione_sociale,partita_iva FROM public.anagrafica_azienda WHERE company_id=$1",[A])).rows).toEqual([{ragione_sociale:"Synthetic company",partita_iva:"00000000000"}]);
  expect((await q("UPDATE public.anagrafica_azienda SET ragione_sociale='Unauthorized settings edit' WHERE company_id=$1 RETURNING company_id",[A])).rows).toEqual([]);
  await rejected(()=>q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato) VALUES(gen_random_uuid(),$1,'fattura','bozza')",[A]));
  await rejected(()=>q("SELECT private.commercial_rls_rpc_625683($1,$2)",[A,JSON.stringify(payload)]));
 }));
 it("keeps native empty-draft recovery and copy request idempotency without edit3",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow","can_view_billing.3":"deny"});
  const empty=await create({tipo:"fattura"});expect(await create({tipo:"fattura"})).toMatchObject({id:empty.id,riutilizzata:true});
  const source=await create();const copy=await create(payload,A,source.id,REQUEST);
  expect(copy.id).not.toBe(source.id);expect(await create(payload,A,source.id,REQUEST)).toMatchObject({id:copy.id,riutilizzata:true});
 }));
 it("creates a credit draft with7 independently from denied2, and never derives7 from2",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"deny","can_view_billing.7":"allow"});
  const made=await create({...payload,tipo:"nota_credito"});expect((await q("SELECT tipo,stato FROM public.documenti_fiscali WHERE id=$1",[made.id])).rows).toEqual([{tipo:"nota_credito",stato:"bozza"}]);
  await rejected(()=>create());
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow","can_view_billing.7":"deny"});await rejected(()=>create({...payload,tipo:"nota_credito"}));
 }));
 it("retains the native proforma counter without granting general settings editing",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow","can_view_billing.3":"deny"});
  const made=await create({...payload,tipo:"proforma"});
  expect((await q("SELECT stato,numero,numero_progressivo FROM public.documenti_fiscali WHERE id=$1",[made.id])).rows[0]).toMatchObject({stato:"bozza",numero_progressivo:"1",numero:expect.stringMatching(/^PF-/)});
  expect((await q("UPDATE public.anagrafica_azienda SET ultimo_numero_proforma=999 WHERE company_id=$1 RETURNING company_id",[A])).rows).toEqual([]);
 }));
 it("applies saved creation denial to both existing native branches before any write",run(async()=>{
  await policy({"can_view_billing.2":"deny"},true);
  for(const name of ["private.commercial_raw_rpc_625683","private.commercial_rls_rpc_625683"]) {
   if(name.includes("_raw_")) await db.exec("RESET ROLE"); else await actor();
   await rejected(()=>q(`SELECT ${name}($1,$2)`,[A,JSON.stringify(payload)]));
  }
  expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
 }));
 it("keeps the native DDT family independent from a billing draft denial",run(async()=>{
  await q("INSERT INTO public.anagrafica_azienda(company_id,ragione_sociale) VALUES($1,'Native DDT source')",[A]);
  await policy({"can_view_billing.2":"deny"},true);
  for(const name of ["private.commercial_raw_rpc_625683","private.commercial_rls_rpc_625683"]) {
   if(name.includes("_raw_")) await db.exec("RESET ROLE"); else await actor();
   const r=(await q(`SELECT ${name}($1,$2) result`,[A,JSON.stringify({...payload,tipo:"ddt"})])).rows[0].result;
   expect(r).toHaveProperty("id");
  }
  expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali WHERE tipo='ddt'")).rows).toEqual([{n:2}]);
 }));
 it("retains tenant and actual new-source visibility checks",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow"});
  await rejected(()=>create(payload,B));
  for(const id of [HIDDEN,FOREIGN])await rejected(()=>create({...payload,ordine_id:id}));
  expect((await create({...payload,ordine_id:OWN})).id).toBeTruthy();
 }));
 it("cannot use a draft grant to forge payments or SDI transmission",run(async()=>{
  await policy({"can_view_billing.1":"allow","can_view_billing.2":"allow"});
  for(const patch of [{importo_pagato:122},{pagato_at:"2026-01-03"},{sdi_id_trasmissione:"forged"},{sdi_stato:"RC"}])await rejected(()=>create({...payload,...patch}));
  expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
 }));
 it("exposes no native body, executor role or anonymous command",run(async()=>{
  expect((await q("SELECT pg_has_role('authenticated','eic_billing_create_executor','MEMBER') member")).rows).toEqual([{member:false}]);
  expect((await q("SELECT has_function_privilege('authenticated','private.authorization_billing_create_native(uuid,jsonb)','EXECUTE') native,has_function_privilege('anon','public.authorization_billing_create(uuid,jsonb,uuid,uuid)','EXECUTE') anonymous")).rows).toEqual([{native:false,anonymous:false}]);
 }));
});
