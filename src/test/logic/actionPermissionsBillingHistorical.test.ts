import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationBillingHistoricalBefore,authorizationBillingHistoricalFollowing,authorizationBillingHistoricalCompositeRegistry,historicalBillingMigration} from "../fixtures/authorizationBillingHistorical";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const migration=()=>historicalBillingMigration('20290810204000_action_permissions_billing_delete_commands');
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationBillingHistoricalBefore(),"groups");},30_000);
afterAll(async()=>{await db?.close();});
describe("canonical fiscal history with direct original definers",()=>{
 it("reproduces2040's rejected public evidence ACL on the actual historical definition",async()=>{
  expect((await q("SELECT md5(prosrc)hash,prosecdef,has_function_privilege('authenticated',oid,'EXECUTE')accessible FROM pg_proc WHERE oid='public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure")).rows).toEqual([{hash:'e7d5793224f32c4f1ca6a923f89a531a',prosecdef:true,accessible:true}]);
  await expect(db.exec("DO $$DECLARE t regprocedure:='public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure;BEGIN IF has_function_privilege('authenticated',t,'EXECUTE')THEN RAISE EXCEPTION 'Fiscal evidence predicate drift' USING ERRCODE='55000';END IF;END$$;")).rejects.toMatchObject({code:'55000'});
 });
 it("reproduces the generic composite-registry55000 and checks the finite factory boundary",async()=>{
  await db.exec('BEGIN');try{
   await db.exec(authorizationBillingHistoricalCompositeRegistry());
   await db.exec('CREATE ROLE eic_billing_delete_executor NOLOGIN INHERIT NOBYPASSRLS;GRANT authenticated TO eic_billing_delete_executor');
   await db.exec('SAVEPOINT generic_discovery');
   try{await expect(q("SELECT * FROM private.fattura_rpc_implementazioni('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure)")).rejects.toMatchObject({code:'55000'});}finally{await db.exec('ROLLBACK TO generic_discovery;RELEASE generic_discovery');}
   const sql=migration();const block=sql.slice(sql.indexOf('DO $never_delivered$'),sql.indexOf('DO $commands$'));
   // Each accepted serialization maps to the same actual pg_proc boundary.
   for(const signature of ['documento_fattura_mai_uscita(documenti_fiscali)','public.documento_fattura_mai_uscita(documenti_fiscali)','documento_fattura_mai_uscita(public.documenti_fiscali)','public.documento_fattura_mai_uscita(public.documenti_fiscali)']){
    await q('UPDATE private.commercial_rpc_versions SET signature=$1',[signature]);await db.exec(block);
    expect((await q("SELECT md5(prosrc)hash,prosecdef,has_function_privilege('authenticated',oid,'EXECUTE')exposed FROM pg_proc WHERE oid='private.authorization_billing_never_delivered_native(public.documenti_fiscali)'::regprocedure")).rows).toEqual([{hash:'e7d5793224f32c4f1ca6a923f89a531a',prosecdef:true,exposed:false}]);
    await db.exec('DROP FUNCTION private.authorization_billing_never_delivered_native(public.documenti_fiscali)');
   }
   await db.exec('GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_1425278(public.documenti_fiscali)TO authenticated;SAVEPOINT exposed_native');
   try{await expect(db.exec(block)).rejects.toMatchObject({code:'55000'});}finally{await db.exec('ROLLBACK TO exposed_native;RELEASE exposed_native');}
  }finally{await db.exec('ROLLBACK;RESET ROLE');}
 });
 it("applies2040 without changing original ACL/mode and keeps every new private body restricted",async()=>{
  const before=(await q("SELECT oid,proacl::text acl,prosecdef,proowner FROM pg_proc WHERE oid IN('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure,'public.documento_elimina_bozza(uuid)'::regprocedure,'public.documento_ripristina(uuid)'::regprocedure)ORDER BY oid")).rows;
  await db.exec(migration());expect((await q("SELECT oid,proacl::text acl,prosecdef,proowner FROM pg_proc WHERE oid IN('public.documento_fattura_mai_uscita(public.documenti_fiscali)'::regprocedure,'public.documento_elimina_bozza(uuid)'::regprocedure,'public.documento_ripristina(uuid)'::regprocedure)ORDER BY oid")).rows).toEqual(before);
  expect((await q("SELECT proname,prosecdef,has_function_privilege('authenticated',oid,'EXECUTE')exposed FROM pg_proc WHERE proname IN('authorization_billing_remove_native','authorization_billing_restore_native','authorization_billing_never_delivered_native')ORDER BY proname")).rows).toEqual([{proname:'authorization_billing_never_delivered_native',prosecdef:true,exposed:false},{proname:'authorization_billing_remove_native',prosecdef:false,exposed:false},{proname:'authorization_billing_restore_native',prosecdef:false,exposed:false}]);
 });
 it("applies all2050–2080guards against native historical constructor bodies and actual parsed policy clauses",async()=>{await db.exec(authorizationBillingHistoricalFollowing());expect((await q("SELECT to_regprocedure('public.authorization_billing_delivery_check(uuid,uuid)')IS NOT NULL ready")).rows).toEqual([{ready:true}]);},30_000);
 it("executes actual draft creation/deletion and restore with the direct historical natives",async()=>{
  await db.exec('BEGIN');try{
   await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await q("UPDATE public.staff_permissions SET can_view_billing=false,can_view_prima_nota=false,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:Object.fromEntries([1,2,3,8].map(n=>['can_view_billing.'+n,{decision:'allow',scope:'company'}]))})]);await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec('SET LOCAL ROLE authenticated');
   const made=(await q("SELECT public.authorization_billing_create($1,'{\"tipo\":\"fattura\",\"cliente_snapshot\":{\"ragione_sociale\":\"Historical customer\"},\"righe\":[]}'::jsonb)r",[A])).rows[0].r as {id:string};
   expect((await q("SELECT public.authorization_billing_delete_draft($1,$2)r",[A,made.id])).rows[0].r).toHaveProperty('id',made.id);expect((await q("SELECT public.authorization_billing_document_check($1,$2,'can_view_billing.9')allowed",[A,made.id])).rows).toEqual([{allowed:false}]);await q("SELECT public.authorization_billing_restore($1,$2)",[A,made.id]);expect((await q("SELECT stato,deleted_at FROM public.documenti_fiscali WHERE id=$1",[made.id])).rows).toEqual([{stato:'bozza',deleted_at:null}]);
  }finally{await db.exec('ROLLBACK;RESET ROLE');}
 });
 it("keeps direct INSERT closed for owned/private/foreign sources and refuses forged new command sources",async()=>{
  await db.exec('BEGIN');try{
   const privateOrder='ff6b0000-0000-4000-8000-000000000001',foreignOrder='ff6b0000-0000-4000-8000-000000000002';
   await q("INSERT INTO public.orders(id,company_id,source_private)VALUES($1,$3,true),($2,$4,false)",[privateOrder,foreignOrder,A,B]);
   await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN('can_view_billing.1','can_view_billing.2')");await q("UPDATE public.staff_permissions SET can_view_billing=false,can_view_prima_nota=false,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:{'can_view_billing.1':{decision:'allow',scope:'company'},'can_view_billing.2':{decision:'allow',scope:'company'}}})]);await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec('SET LOCAL ROLE authenticated');
   for(const [company,order]of [[A,null],[A,privateOrder],[B,foreignOrder]]){
    await db.exec('SAVEPOINT denied');try{await expect(q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,ordine_id)VALUES(gen_random_uuid(),$1,'fattura','bozza','Bozza raw',$2)RETURNING id",[company,order])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO denied;RELEASE denied');}
   }
   for(const order of [privateOrder,foreignOrder]){
    await db.exec('SAVEPOINT denied');try{await expect(q("SELECT public.authorization_billing_create($1,jsonb_build_object('tipo','fattura','ordine_id',$2::uuid))",[A,order])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO denied;RELEASE denied');}
   }
   expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
  }finally{await db.exec('ROLLBACK;RESET ROLE');}
 });
 it("checks the actual persisted row outside creation even if the caller fabricates a source record",async()=>{
  await db.exec('BEGIN');try{
   const order='ff6b0000-0000-4000-8000-000000000003',hidden='ff6b0000-0000-4000-8000-000000000004';
   await q("INSERT INTO public.orders(id,company_id,source_private)VALUES($1,$2,true)",[order,A]);await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,ordine_id)VALUES($1,$2,'fattura','emessa','PRIVATE',$3)",[hidden,A,order]);
   await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='can_view_billing.1'");await q("UPDATE public.staff_permissions SET can_view_billing=false,can_view_prima_nota=false,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:{'can_view_billing.1':{decision:'allow',scope:'company'}}})]);await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec('SET LOCAL ROLE authenticated');
   await q("SELECT private.authorization_billing_fiscal_row_source($1,jsonb_populate_record(NULL::public.documenti_fiscali,jsonb_build_object('id',$2::uuid,'company_id',$1::uuid,'tipo','fattura','stato','emessa')))",[A,hidden]);
   expect((await q("SELECT id FROM public.documenti_fiscali WHERE id=$1",[hidden])).rows).toEqual([]);
   expect((await q("SELECT public.authorization_billing_fiscal_source($1,$2)allowed",[A,hidden])).rows).toEqual([{allowed:false}]);
  }finally{await db.exec('ROLLBACK;RESET ROLE');}
 });

});
