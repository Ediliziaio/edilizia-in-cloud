import {beforeAll,afterAll,describe,it,expect} from "vitest";
import {ledgerTestDatabase,type LedgerTestDatabase} from "../fixtures/authorizationLedgerTestDatabase";
import {authorizationPaymentsCommandsFixture} from "../fixtures/authorizationPaymentsCommands";
import {AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U} from "../fixtures/authorizationDatabase";
let db:LedgerTestDatabase;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const I='ff720000-0000-4000-8000-000000000001';
const COST='ff720000-0000-4000-8000-000000000002',KEY='ff720000-0000-4000-8000-000000000003';
async function tx(test:()=>Promise<void>){await db.exec('BEGIN');try{await test();}finally{await db.exec('ROLLBACK;RESET ROLE');}}
async function settings(actions:Record<string,'allow'|'deny'>,costs=true){
 await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_manage_payments.%' OR action_id IN('can_view_billing.1','can_view_prima_nota.2','can_view_prima_nota.5')");
 await q("UPDATE public.staff_permissions SET can_view_billing=false,can_manage_payments=false,can_view_prima_nota=false,can_view_costs=$3,can_view_tesoreria=false,can_view_scadenzario=false,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,costs,JSON.stringify({version:1,actions:Object.fromEntries(Object.entries({'can_view_billing.1':'allow','can_view_prima_nota.2':'deny','can_view_prima_nota.5':'deny',...actions}).map(([id,decision])=>[id,{decision,scope:'company'}]))})]);
 await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec('SET LOCAL ROLE authenticated');
}
async function invoice(){await q("INSERT INTO public.invoices(id,company_id,invoice_number,external_provider,document_type,status,total,paid_amount)VALUES($1,$2,'PAYMENT-NATIVE','xml_import','invoice','issued',100,0)",[I,A]);}
async function cost(company=A){await q("INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,is_paid)VALUES($1,$2,'Native VAT cost',100,22,false)",[COST,company]);}
async function denied(sql:string,args:unknown[],code='42501'){await db.exec('SAVEPOINT denied');try{await expect(q(sql,args)).rejects.toMatchObject({code});}finally{await db.exec('ROLLBACK TO denied;RELEASE denied');}}
const receive=()=>q("SELECT public.authorization_payments_receive($1,'invoice',$2,$3,20,'cash','2026-01-03')r",[A,I,KEY]);
const spend=()=>q("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','contanti')r",[A,COST,KEY]);
beforeAll(async()=>{db=await ledgerTestDatabase(authorizationPaymentsCommandsFixture(),'groups');},30_000);
afterAll(async()=>{await db?.close();});
describe('five finite native payment commands',()=>{
 it('loads the full fingerprinted receipt/cost command closure',async()=>{expect((await q("SELECT count(*)::int n FROM pg_proc WHERE proname IN('authorization_payments_receive','authorization_payments_reverse_receipt','authorization_payments_spend','authorization_payments_reverse_spend')")).rows).toEqual([{n:4}]);});
 it('checks bank split confirmation inside both factory implementations, never in the dispatcher',async()=>{
  const r=(await q("SELECT p.oid::regprocedure::text f,p.prosecdef d,strpos(p.prosrc,'authorization_payments_write_check(p_company,''can_manage_payments.5'')')>0 c FROM pg_proc p WHERE p.oid IN('private.commercial_raw_rpc_1186203(uuid,uuid,jsonb,text)'::regprocedure,'private.commercial_rls_rpc_1186203(uuid,uuid,jsonb,text)'::regprocedure,'public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)'::regprocedure)ORDER BY 1")).rows;
  expect(r).toEqual([{f:'bank_conferma_ripartizione(uuid,uuid,jsonb,text)',d:false,c:false},{f:'private.commercial_raw_rpc_1186203(uuid,uuid,jsonb,text)',d:true,c:true},{f:'private.commercial_rls_rpc_1186203(uuid,uuid,jsonb,text)',d:false,c:true}]);
  expect((await q("SELECT md5(prosrc)h FROM pg_proc WHERE oid='public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)'::regprocedure")).rows).toEqual([{h:'905c2cdc193a69b95691f3d0f9e81495'}]);
 });
 it('registers a real imported receipt with its PN callback while manual PN is denied',async()=>{
  await db.exec('BEGIN');try{
   await q("INSERT INTO public.invoices(id,company_id,invoice_number,external_provider,document_type,status,total,paid_amount)VALUES($1,$2,'PAYMENT-NATIVE','xml_import','invoice','issued',100,0)",[I,A]);
   await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_manage_payments.%' OR action_id IN('can_view_billing.1','can_view_prima_nota.2')");
   await q("UPDATE public.staff_permissions SET can_view_billing=false,can_manage_payments=false,can_view_prima_nota=false,can_view_tesoreria=false,can_view_scadenzario=false,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:{'can_view_billing.1':{decision:'allow',scope:'company'},'can_manage_payments.1':{decision:'allow',scope:'company'},'can_view_prima_nota.2':{decision:'deny',scope:'company'}}})]);
   await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[U]);await db.exec('SET LOCAL ROLE authenticated');
   const r=(await q("SELECT public.authorization_payments_receive($1,'invoice',$2,gen_random_uuid(),20,'cash','2026-01-03')r",[A,I])).rows[0].r;expect(r).toHaveProperty('esito','registrato');
   await db.exec('RESET ROLE');expect((await q('SELECT amount,invoice_id,is_auto FROM public.prima_nota_entries WHERE invoice_id=$1',[I])).rows).toEqual([{amount:'20',invoice_id:I,is_auto:true}]);
  }finally{await db.exec('ROLLBACK;RESET ROLE');}
 });
 it('replays the same imported request once and rejects changed payload or over-budget receipts',async()=>{await tx(async()=>{
  await invoice();await settings({'can_manage_payments.1':'allow'});const first=(await receive()).rows[0].r;expect((await receive()).rows[0].r).toMatchObject({replayed:true});
  await denied("SELECT public.authorization_payments_receive($1,'invoice',$2,$3,21,'cash','2026-01-03')",[A,I,KEY],'PT409');
  await denied("SELECT public.authorization_payments_receive($1,'invoice',$2,gen_random_uuid(),90,'cash','2026-01-03')",[A,I],'23514');
  await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n,sum(amount)amount FROM public.invoice_payments WHERE invoice_id=$1',[I])).rows).toEqual([{n:1,amount:'20'}]);expect(first).toHaveProperty('esito','registrato');
 });});
 it('denies the actual native receipt before its idempotent return after revocation',async()=>{await tx(async()=>{
  await invoice();await settings({'can_manage_payments.1':'allow'});await receive();await db.exec('RESET ROLE');await settings({'can_manage_payments.1':'deny'});
  await denied("SELECT public.registra_incasso_importato_idempotente($1,$2,$3,20,'2026-01-03','cash')",[A,I,KEY]);
  await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n FROM public.invoice_payments WHERE invoice_id=$1',[I])).rows).toEqual([{n:1}]);
 });});
 it('reverses an imported payment through its native balance and PN callback without PNdelete authority',async()=>{await tx(async()=>{
  await invoice();await settings({'can_manage_payments.1':'allow','can_manage_payments.3':'allow'});const r=(await receive()).rows[0].r as {pagamento_id:string};
  expect((await q("SELECT public.authorization_payments_reverse_receipt($1,'invoice',$2)r",[A,r.pagamento_id])).rows[0].r).toHaveProperty('invoice_id',I);
  await db.exec('RESET ROLE');expect((await q('SELECT paid_amount FROM public.invoices WHERE id=$1',[I])).rows).toEqual([{paid_amount:'0'}]);expect((await q('SELECT count(*)::int n FROM public.invoice_payments WHERE invoice_id=$1',[I])).rows).toEqual([{n:0}]);
 });});
 it('keeps reversal3 separate from receiving1 and rolls back denied callbacks',async()=>{await tx(async()=>{
  await invoice();await settings({'can_manage_payments.1':'allow','can_manage_payments.3':'deny'});const r=(await receive()).rows[0].r as {pagamento_id:string};
  await denied("SELECT public.authorization_payments_reverse_receipt($1,'invoice',$2)",[A,r.pagamento_id]);await db.exec('RESET ROLE');expect((await q('SELECT paid_amount FROM public.invoices WHERE id=$1',[I])).rows).toEqual([{paid_amount:'20'}]);expect((await q('SELECT count(*)::int n FROM public.prima_nota_entries WHERE invoice_payment_id=$1',[r.pagamento_id])).rows).toEqual([{n:1}]);
 });});
 it('registers VAT-inclusive cost payment with original account/idempotency rules and manualPN denied',async()=>{await tx(async()=>{
  await cost();await settings({'can_manage_payments.2':'allow'});expect((await spend()).rows[0].r).toMatchObject({pagato:122,residuo:0});expect((await spend()).rows[0].r).toMatchObject({gia_registrato:true});
  await db.exec('RESET ROLE');expect((await q('SELECT amount,direction,is_auto FROM public.prima_nota_entries WHERE cost_id=$1',[COST])).rows).toEqual([{amount:'122',direction:'uscita',is_auto:true}]);expect((await q('SELECT amount,is_paid FROM public.company_costs WHERE id=$1',[COST])).rows).toEqual([{amount:'100',is_paid:true}]);
 });});
 it('reverses cost payments only with4 while receiving1 is denied',async()=>{await tx(async()=>{
  await cost();await settings({'can_manage_payments.1':'deny','can_manage_payments.2':'allow','can_manage_payments.4':'allow'});await spend();await q("SELECT public.authorization_payments_reverse_spend($1,$2,'2026-01-04')",[A,COST]);
  await db.exec('RESET ROLE');expect((await q('SELECT is_paid FROM public.company_costs WHERE id=$1',[COST])).rows).toEqual([{is_paid:false}]);expect((await q("SELECT count(*)::int n FROM public.prima_nota_entries WHERE cost_id=$1 AND reversal_of IS NOT NULL AND direction='entrata'",[COST])).rows).toEqual([{n:1}]);
 });});
 it('denies4 before native cost reversal and keeps the ledger unchanged',async()=>{await tx(async()=>{
  await cost();await settings({'can_manage_payments.2':'allow','can_manage_payments.4':'deny'});await spend();await denied("SELECT public.storna_pagamenti_costo($1,'2026-01-04')",[COST]);await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n FROM public.prima_nota_entries WHERE cost_id=$1',[COST])).rows).toEqual([{n:1}]);
 });});
 it('rejects foreign tenant, unavailable source module and forged account IDs atomically',async()=>{await tx(async()=>{
  await cost();await settings({'can_manage_payments.2':'allow'},false);await denied("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','contanti')",[B,COST,KEY]);
  await db.exec('RESET ROLE');await settings({'can_manage_payments.2':'allow'});await denied("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','contanti',NULL,NULL,NULL,$4)",[A,COST,KEY,B],'23514');
  await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n FROM public.prima_nota_entries WHERE cost_id=$1',[COST])).rows).toEqual([{n:0}]);
 });});

 it('links existing bank evidence with5 while2 is denied and creates no extra cash',async()=>{await tx(async()=>{
  const bank='ff720000-0000-4000-8000-000000000050';await cost();await q("INSERT INTO public.bank_transactions(id,company_id,amount,transaction_type,booking_date)VALUES($1,$2,-122,'debit','2026-01-03')",[bank,A]);
  await settings({'can_manage_payments.2':'allow'});const paid=(await q("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','bonifico')r",[A,COST,KEY])).rows[0].r as {prima_nota_id:string};
  await db.exec('RESET ROLE');await settings({'can_manage_payments.2':'deny','can_manage_payments.5':'allow'});await db.exec('RESET ROLE');await q('UPDATE public.staff_permissions SET can_view_tesoreria=true WHERE user_id=$1 AND company_id=$2',[U,A]);await db.exec('SET LOCAL ROLE authenticated');
  expect((await q("SELECT public.authorization_payments_spend($1,$2,gen_random_uuid(),122,'2026-01-03','bonifico',NULL,$3,$4)r",[A,COST,bank,paid.prima_nota_id])).rows[0].r).toMatchObject({gia_registrato:true});
  await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n FROM public.prima_nota_entries WHERE cost_id=$1',[COST])).rows).toEqual([{n:1}]);expect((await q('SELECT bank_transaction_id FROM public.prima_nota_entries WHERE id=$1',[paid.prima_nota_id])).rows).toEqual([{bank_transaction_id:bank}]);
 });});
 it('requires2 for a new expense even when5 permits the bank link, with complete rollback',async()=>{await tx(async()=>{
  const bank='ff720000-0000-4000-8000-000000000051';await cost();await q("INSERT INTO public.bank_transactions(id,company_id,amount,transaction_type,booking_date)VALUES($1,$2,-122,'debit','2026-01-03')",[bank,A]);await settings({'can_manage_payments.2':'deny','can_manage_payments.5':'allow'});await db.exec('RESET ROLE');await q('UPDATE public.staff_permissions SET can_view_tesoreria=true WHERE user_id=$1 AND company_id=$2',[U,A]);await db.exec('SET LOCAL ROLE authenticated');
  await denied("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','bonifico',NULL,$4)",[A,COST,KEY,bank]);await db.exec('RESET ROLE');expect((await q('SELECT count(*)::int n FROM public.prima_nota_entries WHERE cost_id=$1',[COST])).rows).toEqual([{n:0}]);expect((await q('SELECT linked_cost_id FROM public.bank_transactions WHERE id=$1',[bank])).rows).toEqual([{linked_cost_id:null}]);
 });});
 it('does not lend the bank source from5 or accept forged existing-payment IDs',async()=>{await tx(async()=>{
  const bank='ff720000-0000-4000-8000-000000000052';await cost();await q("INSERT INTO public.bank_transactions(id,company_id,amount,transaction_type,booking_date)VALUES($1,$2,-122,'debit','2026-01-03')",[bank,A]);await settings({'can_manage_payments.2':'allow','can_manage_payments.5':'allow'});
  await denied("SELECT public.authorization_payments_spend($1,$2,$3,122,'2026-01-03','bonifico',NULL,$4)",[A,COST,KEY,bank]);
 });});

 it('recovers the actual imported receipt key without borrowing the coarse writer gate',async()=>{await tx(async()=>{
  await invoice();await settings({'can_manage_payments.1':'allow'});await receive();expect((await q("SELECT public.authorization_payments_recover($1,'invoice',$2,$3)r",[A,I,KEY])).rows[0].r).toBe('registrato');
 });});
 it('registers and reverses a native fiscal receipt with exact ledger attribution and retry',async()=>{await tx(async()=>{
  const d='ff720000-0000-4000-8000-000000000060';await q("INSERT INTO public.documenti_fiscali(id,company_id,tipo,stato,numero,totale_documento,totale_da_pagare,importo_pagato)VALUES($1,$2,'fattura','emessa','NATIVE-FISCAL',100,100,0)",[d,A]);await settings({'can_manage_payments.1':'allow','can_manage_payments.3':'allow'});
  const r=(await q("SELECT public.authorization_payments_receive($1,'fiscal',$2,$3,20,'contanti','2026-01-03')r",[A,d,KEY])).rows[0].r;
  expect(typeof r).toBe('string');await q("SELECT public.authorization_payments_reverse_receipt($1,'fiscal',$2)",[A,r]);await q("SELECT public.authorization_payments_reverse_receipt($1,'fiscal',$2)",[A,r]);
  await db.exec('RESET ROLE');expect((await q('SELECT sum(importo_centesimi)total,count(*)::int n FROM private.fattura_ledger_eventi WHERE fattura_id=$1',[d])).rows).toEqual([{total:'0',n:2}]);
 });});

 it('reverses a received-invoice flag only with reversal4, through the native supplier body',async()=>{await tx(async()=>{
  const R='ff720000-0000-4000-8000-000000000010';
  await q("INSERT INTO public.fatture_ricevute(id,company_id,tipo_documento,totale_documento,stato,pagata_il,pagamento_segnato_at)VALUES($1,$2,'TD01',100,'registrata','2026-01-03',now())",[R,A]);
  await settings({'can_manage_payments.2':'allow','can_manage_payments.4':'deny'});
  await denied('SELECT public.annulla_saldo_fattura_ricevuta($1)',[R]);
  await db.exec('RESET ROLE');expect((await q('SELECT pagata_il IS NOT NULL paid FROM public.fatture_ricevute WHERE id=$1',[R])).rows).toEqual([{paid:true}]);
  await settings({'can_manage_payments.4':'allow'});
  expect((await q('SELECT public.annulla_saldo_fattura_ricevuta($1)r',[R])).rows[0].r).toBe(true);
  await db.exec('RESET ROLE');expect((await q('SELECT pagata_il,pagamento_segnato_at FROM public.fatture_ricevute WHERE id=$1',[R])).rows).toEqual([{pagata_il:null,pagamento_segnato_at:null}]);
 });});
});
