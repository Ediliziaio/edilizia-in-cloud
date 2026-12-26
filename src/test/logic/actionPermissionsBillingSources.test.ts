import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {createHash} from "node:crypto";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingSourcesFixture} from "../fixtures/authorizationBillingSources";
import {billingHistoryFunction} from "../fixtures/authorizationBillingCanonicalNative";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const S="ff690000-0000-4000-8000-000000000001",D="ff690000-0000-4000-8000-000000000002";
const data={tipo:"fattura",righe:[{descrizione:"Source service",quantita:1,prezzo_unitario:100,aliquota_iva:22}],cliente_snapshot:{ragione_sociale:"Native source"}};
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const actor=async()=>{await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec("SET LOCAL ROLE authenticated");};
const policy=async(rules:Record<string,string>)=>{await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=false,can_view_prima_nota=false,can_view_warehouse=true,can_edit_tickets=true,can_view_manutenzione=true,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:"company"}]))})]);await actor();};
const allow={"can_view_billing.1":"allow","can_view_billing.2":"allow","can_view_billing.3":"deny","can_view_billing.4":"deny"};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec("RESET ROLE;BEGIN");try{await fn();}finally{await db.exec("ROLLBACK;RESET ROLE");}};
const rejected=async(fn:()=>Promise<unknown>,code="42501")=>{await db.exec("SAVEPOINT denied");try{await expect(fn()).rejects.toMatchObject({code});}finally{await db.exec("ROLLBACK TO denied;RELEASE denied");}};
const source=async(kind:string,payload:unknown=data,company=A)=>(await q("SELECT public.authorization_billing_create_source($1,$2,$3,NULL,$4,'{}','2026-01-01','2026-01-31')result",[company,kind,S,JSON.stringify(payload)])).rows[0].result;
const ddt=async()=>{await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,data_emissione,righe,cliente_snapshot,anagrafica_id,totale_da_pagare,importo_pagato,ddt_causale_trasporto)VALUES($1,$2,'ddt','emessa','DDT-1','2026-01-03',$3,'{\"ragione_sociale\":\"Native customer\",\"partita_iva\":\"01234567890\"}',$4,122,0,'vendita')",[S,A,JSON.stringify(data.righe),D]);};
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingSourcesFixture(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("finite invoice construction from native DDT/ticket/contract sources",()=>{
 it("pins each direct source body to its independent canonical history",()=>{
  for(const [file,name,expected]of[["20290423122000_documento_fattura_da_ddt_atomica","documento_fattura_da_ddt","463305357a514c6a96cbe5bbd0703ef1"],["20290808090000_ddt_fatturazione_cumulativa","documento_fattura_da_ddt_multipli","33ef947d34189b002b34227bcdbef265"],["20290724103200_assistenza_scadenza_atomica","assistenza_crea_fattura","13ff56c01e8d4afefbb4928f468e4d98"],["20290724103400_manutenzione_fatture_canone","manutenzione_crea_fattura_canone","cf438bc1c71ca3fdc0ccd57952719d2d"]]){
   const definition=billingHistoryFunction(file,name),delimiter=/\bas\s+(\$\w*\$)/i.exec(definition)!;const start=delimiter.index+delimiter[0].length;
   expect(createHash("md5").update(definition.slice(start,definition.indexOf(delimiter[1],start))).digest("hex")).toBe(expected);
  }
 });
 it("creates and reuses the actual ticket invoice with2 and no editing/emission rights",run(async()=>{
  await q("INSERT INTO public.tickets(id,company_id,a_pagamento,pagato)VALUES($1,$2,true,false)",[S,A]);await policy(allow);
  const result=await source("ticket");expect(result).toHaveProperty("id");expect(await source("ticket")).toMatchObject({id:(result as {id:string}).id,riutilizzata:true});
  expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali WHERE tipo='fattura'")).rows).toEqual([{n:1}]);
 }));
 it("preserves native ticket payment/source refusal and rolls back a late source-link write",run(async()=>{
  await q("INSERT INTO public.tickets(id,company_id,a_pagamento,pagato)VALUES($1,$2,true,true)",[S,A]);await policy(allow);await rejected(()=>source("ticket"),"P0001");
  await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',true)");await q("UPDATE public.tickets SET pagato=false WHERE id=$1",[S]);
  await db.exec("CREATE FUNCTION public.synthetic_ticket_refusal()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Source revoked after draft' USING ERRCODE='42501';END$$;CREATE TRIGGER synthetic_ticket_refusal BEFORE UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.synthetic_ticket_refusal();");
  await actor();await rejected(()=>source("ticket"));expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali")).rows).toEqual([{n:0}]);
 }));
 it("refuses a period after expiry without creating an invoice",run(async()=>{
  await q("INSERT INTO public.contratti_manutenzione(id,company_id,data_inizio,data_scadenza)VALUES($1,$2,'2025-01-01','2025-12-31')",[S,A]);await policy(allow);
  await db.exec("SAVEPOINT expired");
  try{await expect(source("contract")).rejects.toThrow("Il contratto è scaduto");}finally{await db.exec("ROLLBACK TO expired;RESET ROLE");}
  expect((await q("SELECT count(*)::int AS n FROM public.manutenzione_fatture_canone")).rows).toEqual([{n:0}]);
 }));
 it("retains the actual contract period idempotence and overlap refusal",run(async()=>{
  await q("INSERT INTO public.contratti_manutenzione(id,company_id,data_inizio)VALUES($1,$2,'2026-01-01')",[S,A]);await policy(allow);
  const result=await source("contract");expect(result).toHaveProperty("id");expect(await source("contract")).toMatchObject({riutilizzata:true});
  await rejected(()=>q("SELECT public.authorization_billing_create_source($1,'contract',$2,NULL,$3,'{}','2026-01-15','2026-02-01')",[A,S,JSON.stringify(data)]),"P0001");
 }));
 it("creates and reuses a single native DDT invoice without invoking the commercial dispatcher from a definer role",run(async()=>{
  await ddt();await policy(allow);await db.exec("RESET ROLE;CREATE OR REPLACE FUNCTION private.commercial_rpc_restricted(uuid,uuid[])RETURNS boolean LANGUAGE sql AS $$SELECT true$$;");await actor();
  const result=await source("ddt");expect(result).toHaveProperty("id");expect(await source("ddt")).toMatchObject({riutilizzata:true});
 }));
 it("uses genuine multiple-DDT VAT arithmetic and keeps its native source-management dependency",run(async()=>{
  await ddt();await policy(allow);
  await q("SELECT public.authorization_billing_create_source($1,'ddts',NULL,$2,'{}','{}')",[A,[S]]);
  expect((await q("SELECT tipo,imponibile_totale,iva_totale,totale_da_pagare FROM public.documenti_fiscali WHERE tipo='fattura_riepilogativa'")).rows).toEqual([{tipo:"fattura_riepilogativa",imponibile_totale:"100.00",iva_totale:"22.00",totale_da_pagare:"122.00"}]);
 }));
 it("rejects a denied2, missing native source rights and foreign source without a draft or source-link change",run(async()=>{
  await q("INSERT INTO public.tickets(id,company_id,a_pagamento,pagato)VALUES($1,$2,true,false)",[S,A]);await policy({...allow,"can_view_billing.2":"deny"});await rejected(()=>source("ticket"));
  await policy(allow);await rejected(()=>source("ticket",data,B));await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET can_edit_tickets=false WHERE user_id=$1 AND company_id=$2",[U,A]);await actor();await rejected(()=>source("ticket"));
  expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali")).rows).toEqual([{n:0}]);
 }));
 it("does not borrow native DDT management from a fiscal creation grant",run(async()=>{
  await ddt();await policy(allow);await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET can_view_warehouse=false,can_edit_orders=false WHERE user_id=$1 AND company_id=$2",[U,A]);await actor();
  await rejected(()=>source("ddt"));expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali WHERE tipo='fattura'")).rows).toEqual([{n:0}]);
 }));
 it("converts with2+3 atomically, retaining native totals and preventing duplicate retries",run(async()=>{
  await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,note_interne)VALUES($1,$2,'proforma','bozza','PF-1','Original note')",[S,A]);await policy({...allow,"can_view_billing.3":"allow"});
  const payload={...data,documento_correlato_id:S,totale_documento:122,totale_da_pagare:122};
  const result=(await q("SELECT public.authorization_billing_convert($1,$2,$3)result",[A,S,JSON.stringify(payload)])).rows[0].result;
  expect(result).toHaveProperty("id");expect((await q("SELECT stato,note_interne FROM public.documenti_fiscali WHERE id=$1",[S])).rows).toEqual([{stato:"annullata",note_interne:"Original note\nConvertito in fattura: la trovi tra le bozze, prende il numero quando la emetti"}]);
  expect((await q("SELECT public.authorization_billing_convert($1,$2,$3)result",[A,S,JSON.stringify(payload)])).rows[0].result).toMatchObject({riutilizzata:true});
  expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali WHERE tipo='fattura'")).rows).toEqual([{n:1}]);
 }));
 it("requires source editing3 for conversion and rolls back an invoice if the final archival write fails",run(async()=>{
  await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero)VALUES($1,$2,'proforma','bozza','PF-1')",[S,A]);await policy(allow);
  const payload=JSON.stringify({...data,documento_correlato_id:S});await rejected(()=>q("SELECT public.authorization_billing_convert($1,$2,$3)",[A,S,payload]));
  await policy({...allow,"can_view_billing.3":"allow"});await db.exec("RESET ROLE;CREATE FUNCTION public.synthetic_conversion_refusal()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.stato='annullata' THEN RAISE EXCEPTION 'Source revoked after draft' USING ERRCODE='42501';END IF;RETURN NEW;END$$;CREATE TRIGGER zzz_conversion_refusal BEFORE UPDATE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION public.synthetic_conversion_refusal();");
  await actor();await rejected(()=>q("SELECT public.authorization_billing_convert($1,$2,$3)",[A,S,payload]));
  expect((await q("SELECT count(*)::int n FROM public.documenti_fiscali WHERE tipo='fattura'")).rows).toEqual([{n:0}]);expect((await q("SELECT stato FROM public.documenti_fiscali WHERE id=$1",[S])).rows).toEqual([{stato:"bozza"}]);
 }));
});
