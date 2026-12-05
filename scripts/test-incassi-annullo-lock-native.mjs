/** Exact commercial cancellation clones, real two-connection lock-cycle proof.
 * Domain projection/PN fixtures are synthetic; full-history gate is mandatory. */
import assert from 'node:assert/strict';
import {readFileSync}from 'node:fs';
import{startQaCluster}from './test-ciclo-passivo-pg-driver.mjs';
import{prepareScheduleQa}from './scadenza-imported-qa-schema.mjs';
const cl=startQaCluster(),a=cl.connect(),b=cl.connect();
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001',I='30000000-0000-4000-a000-000000000001',S='50000000-0000-4000-a000-000000000001';
const K='40000000-0000-4000-a000-000000000001';let passed=0;
async function identity(db){await db.exec('reset role');await db.query("select set_config('app.uid',$1,false),set_config('app.edit','on',false),set_config('app.readonly','off',false),set_config('app.restricted','on',false)",[U]);await db.exec('set role authenticated');}
async function reset(){await a.exec('reset role');await a.exec('truncate private.scadenza_incassi_richieste,private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_entries,public.prima_nota_test,public.scadenze,public.invoices');await a.query('insert into public.invoices(id,company_id,total,external_provider)values($1,$2,1000,$3)',[I,C,'xml_import']);await a.query("insert into public.scadenze(id,company_id,invoice_id,amount,paid_amount,status,direction,due_date,rata_numero)values($1,$2,$3,1000,0,'da_pagare','entrata','2026-01-01',1)",[S,C,I]);await identity(a);await identity(b);const r=(await a.query("select public.mark_scadenza_paid_con_richiesta($1,200,'contanti','2026-01-03',null,'cassa',$2)x",[S,K])).rows[0].x;return r.pagamento_id;}
async function wait(p){let done=false;p.then(()=>done=true,()=>done=true);await new Promise(r=>setTimeout(r,150));assert.equal(done,false);}
async function cycle(fixed){const payment=await reset();await a.exec('begin');await a.query('select 1 from public.invoices where id=$1 for update',[I]);
 const second=b.query('select public.annulla_pagamento_importata($1)x',[payment]);const secondResult=second.then(x=>({ok:x}),error=>({error}));await wait(second);
 const first=a.query('select public.annulla_incasso_scadenza($1)x',[S]);const firstResult=first.then(x=>({ok:x}),error=>({error}));
 if(!fixed){const [x,y]=await Promise.all([firstResult,secondResult]);assert.equal([x,y].some(r=>r.error?.code==='40P01'),true,'Old payment→invoice vs invoice→payment must reproduce actual40P01');await a.exec('rollback');await b.exec('rollback');}
 else {const x=await firstResult;assert.ok(x.ok,x.error?.message);await a.exec('commit');const y=await secondResult;assert.equal(y.error?.code,'P0002');assert.notEqual(y.error?.code,'40P01');assert.equal((await a.query('select count(*)::int n from public.invoice_payments')).rows[0].n,0);assert.equal((await a.query('select count(*)::int n from public.prima_nota_entries')).rows[0].n,0);await assert.rejects(()=>a.query("select public.mark_scadenza_paid_con_richiesta($1,200,'contanti','2026-01-03',null,'cassa',$2)",[S,K]),/annullato/);}
}
try{
await prepareScheduleQa(a);
await a.exec("set deadlock_timeout='100ms'");await b.exec("set deadlock_timeout='100ms'");
await cycle(false);passed++;
const sql=readFileSync('supabase/migrations/20290811200000_incassi_annullo_ordine_lock.sql','utf8');await a.exec('reset role');await a.exec(sql);await a.exec(sql);passed++;
await cycle(true);passed++;
// Cancellation waits for a successful simultaneous invoice registration.
let payment=await reset();await a.exec('begin');await a.query('select public.registra_incasso_importato_idempotente($1,$2,$3,500,$4,$5)',[C,I,'40000000-0000-4000-a000-000000000002','2026-01-03','cash']);
let cancel=b.query('select public.annulla_pagamento_importata($1)',[payment]);await wait(cancel);await a.exec('commit');await cancel;
assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'500');assert.equal((await a.query('select paid_amount::text x from public.invoices where id=$1',[I])).rows[0].x,'500');passed++;
// The real16 bank guard and native XML trigger use the same invoice lock.
payment=await reset();const recon='40000000-0000-4000-a000-000000000003';await a.exec('reset role');await a.query('insert into public.bank_reconciliations(id,company_id,invoice_id,matched_amount)values($1,$2,$3,400)',[recon,C,I]);await identity(a);
await a.exec('begin');await a.query('insert into public.invoice_payments(company_id,invoice_id,amount,payment_date,payment_method,created_by,reference)values($1,$2,400,$3,$4,$5,$6)',[C,I,'2026-01-03','bank_transfer',U,'recon:'+recon]);cancel=b.query('select public.annulla_pagamento_importata($1)',[payment]);await wait(cancel);await a.exec('commit');await cancel;
assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'400');assert.equal((await a.query('select paid_amount::text x from public.invoices where id=$1',[I])).rows[0].x,'400');passed++;
// Fault injection only in the synthetic fixture: all native deletion effects roll back.
payment=await reset();await a.exec('reset role');await a.exec("create function private.cancel_failure()returns trigger language plpgsql as $$begin raise exception 'Injected PN failure';end$$;create trigger zz_cancel_failure after delete on public.invoice_payments for each row execute function private.cancel_failure();");await identity(a);
await assert.rejects(()=>a.query('select public.annulla_pagamento_importata($1)',[payment]),/Injected PN failure/);assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'200');assert.equal((await a.query('select sum(amount)::text x from public.prima_nota_entries')).rows[0].x,'200');assert.equal((await a.query('select paid_amount::text x from public.invoices where id=$1',[I])).rows[0].x,'200');passed++;
console.log(JSON.stringify({passed,realConcurrentConnections:2,before:'40P01 reproduced',after:'single cancellation; second gets not-found, no deadlock',scope:'Exact real dispatcher/raw/rls and100/16/18/20 SQL; synthetic source/PN schema; full-history required'}));
}finally{await a.close();await b.close();cl.stop();}
