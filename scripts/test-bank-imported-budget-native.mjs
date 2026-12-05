/** Native candidate trigger + original accounting/payment and bank record bodies. Synthetic data only. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
const cluster=startQaCluster(),a=cluster.connect(),b=cluster.connect();
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001',I='30000000-0000-4000-a000-000000000001';
const id=n=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;let passed=0;
async function identity(db){await db.exec('reset role');await db.query("select set_config('app.uid',$1,false),set_config('app.edit','on',false),set_config('app.readonly','off',false),set_config('app.hidden','',false)",[U]);await db.exec('set role authenticated');}
async function reset(provider='fattureincloud'){await a.exec('reset role');await a.exec('truncate private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_test,private.bank_imported_allocations,public.bank_reconciliations,public.invoices');await a.query('insert into public.invoices(id,company_id,total,external_provider)values($1,$2,1000,$3)',[I,C,provider]);await identity(a);await identity(b);}
async function pay(db,key,amount){return db.query('select public.registra_incasso_importato_idempotente($1,$2,$3,$4,$5,$6)x',[C,I,id(key),amount,'2026-01-03','cash']);}
async function bank(db,key,amount){return db.query('select public.qa_bank_budget($1,$2,$3,$4)x',[C,I,id(key),amount]);}
async function state(){await a.exec('reset role');const r=(await a.query(`select (select coalesce(sum(amount),0) from invoice_payments)payments,(select count(*)::int from invoice_payments)n,(select coalesce(sum(amount),0) from prima_nota_test)pn,(select count(*)::int from bank_reconciliations)recs,(select paid_amount from invoices where id=$1)paid`,[I])).rows[0];await identity(a);return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v)]));}
try{
 await a.exec(readFileSync('src/test/fixtures/incassi-importati/schema.sql','utf8'));
 await a.exec(`alter table public.bank_reconciliations add column transaction_id uuid;`);
 await a.exec(readFileSync('src/test/fixtures/incassi-importati/fn-update-invoice-on-payment.sql','utf8'));
 await a.exec(readFileSync('supabase/migrations/20290419100000_tesoreria_importate_xml_senza_doppio_conteggio.sql','utf8'));
 const legacyBank=readFileSync('supabase/migrations/20290419120000_tesoreria_fornitori_e_prove.sql','utf8');
 const reverse=legacyBank.slice(legacyBank.indexOf('CREATE OR REPLACE FUNCTION private.bank_reverse_imported'),legacyBank.indexOf('CREATE OR REPLACE FUNCTION private.tes_conferma_una',legacyBank.indexOf('CREATE OR REPLACE FUNCTION private.bank_reverse_imported')));
 await a.exec(`create function private.bank_operativa_access(uuid,boolean)returns void language plpgsql as $$begin end$$;`);await a.exec(reverse);await a.exec("revoke all on function private.bank_reverse_imported(uuid)from public,anon,authenticated,service_role");
 await a.exec(readFileSync('supabase/migrations/20290811100000_incassi_importati_idempotenti.sql','utf8'));
 await a.exec(readFileSync('supabase/migrations/20290811160000_banca_incassi_importati_budget_canonico.sql','utf8'));
 await a.exec(`create function public.qa_bank_budget(c uuid,i uuid,r uuid,amt numeric)returns jsonb language plpgsql security definer as $$declare out jsonb;begin
 insert into public.bank_reconciliations(id,company_id,invoice_id,transaction_id,matched_amount)values(r,c,i,r,amt);
 insert into public.invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference,created_by)values(i,c,amt,'2026-01-03','bonifico','recon:'||r,auth.uid());
 return private.bank_record_imported(c,r,jsonb_build_object('esterne',jsonb_build_array(jsonb_build_object('invoice_id',i,'importo',amt))));end$$;grant execute on function public.qa_bank_budget(uuid,uuid,uuid,numeric)to authenticated;`);
 for(const provider of ['xml_import','fattureincloud']){
  await reset(provider);await pay(a,1,300);await assert.rejects(()=>bank(b,2,800),/superiore al residuo/);assert.deepEqual(await state(),{payments:300,n:1,pn:300,recs:0,paid:provider==='xml_import'?300:0});passed++;
  await bank(a,3,200);await pay(b,4,500);assert.deepEqual(await state(),{payments:1000,n:3,pn:1000,recs:1,paid:provider==='xml_import'?1000:200});passed++;
  await a.exec('reset role');await a.query("delete from invoice_payments where reference=$1",['recon:'+id(3)]);await a.query('select private.bank_reverse_imported($1)',[id(3)]);await a.query('select private.bank_reverse_imported($1)',[id(3)]);assert.deepEqual(await state(),{payments:800,n:2,pn:800,recs:1,paid:provider==='xml_import'?800:0});passed++;

 }
 await reset();await pay(a,5,300);await a.exec('begin');await bank(a,6,400);const concurrent=bank(b,7,400).then(()=>null,e=>e);await new Promise(r=>setTimeout(r,80));await a.exec('commit');assert.match((await concurrent).message,/superiore al residuo/);assert.deepEqual(await state(),{payments:700,n:2,pn:700,recs:1,paid:400});passed++;
 await reset();await a.exec('reset role');await a.query('update invoices set paid_amount=100 where id=$1',[I]);await identity(a);await assert.rejects(()=>bank(a,8,100),/provenienza certa/);assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:100});passed++;
 await reset();await a.query("select set_config('app.edit','off',false)");await assert.rejects(()=>bank(a,9,100),/Accesso negato/);await identity(a);assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:0});passed++;
 await reset();await assert.rejects(()=>a.query(`insert into invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference)values($1,$2,100,'2026-01-03','cash',$3)`,[I,C,'recon:'+id(10)]),/quota bancaria non coerenti/);assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:0});passed++;
 await reset();await a.query("select set_config('app.uid','',false)");await assert.rejects(()=>bank(a,11,100),/Accesso negato/);await identity(a);assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:0});passed++;
 await reset();await a.query("select set_config('app.hidden',$1,false)",[I]);await assert.rejects(()=>bank(a,12,100),/Accesso negato/);await identity(a);assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:0});passed++;
 const grants=(await a.query("select has_function_privilege('authenticated','private.bank_imported_payment_budget_guard()','execute')authenticated,has_function_privilege('anon','private.bank_imported_payment_budget_guard()','execute')anon,has_function_privilege('service_role','private.bank_imported_payment_budget_guard()','execute')service")).rows[0];assert.deepEqual(grants,{authenticated:false,anon:false,service:false});passed++;
 // A BEFORE INSERT trigger executes before RLS WITH CHECK. Foreign or
 // non-collecting actors must fail42501 while the protected row stays locked.
 await a.exec('reset role');await a.exec(`create or replace function public.user_can_access_company(uuid)returns boolean language sql as $$select $1='${C}'::uuid and auth.uid()='${U}'::uuid$$;
 alter policy source on public.invoices using(public.user_can_access_company(company_id)and id::text<>coalesce(nullif(current_setting('app.hidden',true),''),'none'));
 alter policy payments on public.invoice_payments using(public.user_can_access_company(company_id))with check(public.user_can_access_company(company_id)and public.puo_incassare_fatture(company_id)and not public.utente_sola_lettura(company_id));`);
 for(const actorCase of[{uid:id(901),edit:'on',readonly:'off',hidden:'',visible:0},{uid:U,edit:'off',readonly:'off',hidden:'',visible:1},{uid:U,edit:'on',readonly:'on',hidden:'',visible:1},{uid:U,edit:'on',readonly:'off',hidden:I,visible:0},{uid:'',edit:'on',readonly:'off',hidden:'',visible:0}]){
  await reset();await a.exec('reset role;begin');await a.query('select 1 from invoices where id=$1 for update',[I]);
  await b.exec("reset role;set lock_timeout='200ms'");await b.query("select set_config('app.uid',$1,false),set_config('app.edit',$2,false),set_config('app.readonly',$3,false),set_config('app.hidden',$4,false)",[actorCase.uid,actorCase.edit,actorCase.readonly,actorCase.hidden]);await b.exec('set role authenticated');
  assert.equal((await b.query('select count(*)::int n from invoices where id=$1',[I])).rows[0].n,actorCase.visible);
  await assert.rejects(()=>b.query("insert into invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference)values($1,$2,100,'2026-01-03','cash',$3)",[I,C,'recon:'+id(990)]),e=>e.code==='42501');
  await a.exec('rollback');assert.deepEqual(await state(),{payments:0,n:0,pn:0,recs:0,paid:0});passed++;
 }
 // An authorised imported operation still uses the real row lock.
 await reset();await a.exec('reset role;begin');await a.query('select 1 from invoices where id=$1 for update',[I]);await identity(b);await b.exec("set lock_timeout='200ms'");
 await assert.rejects(()=>b.query("insert into invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference)values($1,$2,100,'2026-01-03','cash',$3)",[I,C,'recon:'+id(991)]),e=>e.code==='55P03');await a.exec('rollback');passed++;
 // ProviderNULL is not an imported budget, so this trigger adds no row lock
 // or new collection-permission rule to the existing native path.
 await reset(null);await a.exec('reset role;begin');await a.query('select 1 from invoices where id=$1 for update',[I]);await identity(b);await b.exec("set lock_timeout='200ms'");
 let nativeError;try{await b.query("insert into invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference)values($1,$2,100,'2026-01-03','cash',$3)",[I,C,'recon:'+id(992)]);}catch(error){nativeError=error;}
 assert.equal(nativeError?.code,'55P03');assert.match(nativeError.where,/fn_update_invoice_on_payment/);assert.doesNotMatch(nativeError.where,/bank_imported_payment_budget_guard/);
 await a.exec('rollback');await b.query("insert into invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference)values($1,$2,100,'2026-01-03','cash',$3)",[I,C,'recon:'+id(992)]);assert.deepEqual(await state(),{payments:100,n:1,pn:100,recs:0,paid:100});passed++;
 console.log(JSON.stringify({passed,realConcurrentConnections:2,scope:'Native original XML/FIC payment trigger and bank record helper; synthetic wrapper and schema, no production data'}));
}finally{await a.close();await b.close();cluster.stop();}
