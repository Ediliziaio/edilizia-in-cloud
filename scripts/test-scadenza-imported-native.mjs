/** Native concurrent transactions; exact historical command + candidates100/18.
 * Synthetic domain schema/projection/PN fixture. Full accounting and RLS chain
 * is separately asserted by master-scadenza-imported-contracts.sql in replay. */
import assert from 'node:assert/strict';
import{startQaCluster}from './test-ciclo-passivo-pg-driver.mjs';
import{prepareScheduleQa}from './scadenza-imported-qa-schema.mjs';
const cl=startQaCluster(),a=cl.connect(),b=cl.connect();
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001',I='30000000-0000-4000-a000-000000000001',S='50000000-0000-4000-a000-000000000001',S2='50000000-0000-4000-a000-000000000002';
const key=n=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;let passed=0;
async function identity(db){await db.exec('reset role');await db.query("select set_config('app.uid',$1,false),set_config('app.edit','on',false),set_config('app.readonly','off',false)",[U]);await db.exec('set role authenticated');}
async function reset(provider='fattureincloud'){await a.exec('reset role');await a.exec('truncate private.scadenza_incassi_richieste,private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_entries,public.prima_nota_test,public.scadenze,public.invoices');await a.query('insert into public.invoices(id,company_id,total,external_provider)values($1,$2,1000,$3)',[I,C,provider]);await a.query("insert into public.scadenze(id,company_id,invoice_id,amount,paid_amount,status,direction,due_date,rata_numero)values($1,$3,$4,500,0,'da_pagare','entrata','2026-01-01',1),($2,$3,$4,500,0,'da_pagare','entrata','2026-02-01',2)",[S,S2,C,I]);await identity(a);}
async function pay(db,k,amount=300){return(await db.query('select public.registra_incasso_importato_idempotente($1,$2,$3,$4,$5,$6)x',[C,I,k,amount,'2026-01-03','cash'])).rows[0].x;}
async function schedule(db,k,amount=200,s=S){return(await db.query('select public.mark_scadenza_paid_con_richiesta($1,$2,$3,$4,$5,$6,$7)x',[s,amount,'contanti','2026-01-03','Test','cassa',k])).rows[0].x;}
async function blocked(p){let done=false;p.then(()=>done=true,()=>done=true);await new Promise(r=>setTimeout(r,120));assert.equal(done,false);}
try{
const restrictedSixArg=process.env.EIC_QA_RESTRICTED_SIX_ARG==='1';
const ids=await prepareScheduleQa(a,{restrictedSixArg});
// Actual post-install catalog guard: the restricted alias remains server-only,
// and unrelated ACL/config drift is still refused before touching any data.
const migration=(await import('node:fs')).readFileSync('supabase/migrations/20290811180000_scadenze_importate_incassi_canonici.sql','utf8');
const postGuard=[...migration.matchAll(/do \$guard\$[\s\S]*?end \$guard\$;/g)][1][0];
const alias='public.mark_scadenza_paid(uuid,numeric,text,date,text,text)';
await a.exec(postGuard);
for(const change of [
 `grant execute on function ${alias} to anon`,
 `grant execute on function ${alias} to service_role with grant option`,
 `revoke execute on function ${alias} from service_role`,
 `alter function ${alias} security definer`,
 `alter function ${alias} set search_path=public`,
]){
 await a.exec('begin');await a.exec(change);
 await assert.rejects(()=>a.exec(postGuard),/EIC_SCADENZA_WRITE_GUARD/);passed++;
 await a.exec('rollback');
}
await a.exec(postGuard);await identity(b);passed++;
for(const provider of['fattureincloud','xml_import']){
 await reset(provider);await pay(a,key(1),300);const first=await schedule(a,key(2));assert.equal(first.success,true);const dto=(await a.query('select public.scadenza_incassi_registrati($1)x',[S])).rows[0].x;assert.equal(dto.length,1);assert.deepEqual(Object.keys(dto[0]).sort(),['data','id','importo']);assert.equal((await schedule(a,key(2))).gia_registrato,true);
 await assert.rejects(()=>schedule(a,key(2),200,S2),/già usata/);await assert.rejects(()=>pay(b,key(3),700),/residuo/);passed++;
 await a.exec('reset role');await identity(a);await a.query('select public.annulla_incasso_scadenza($1)',[S]);await identity(a);await assert.rejects(()=>schedule(a,key(2)),/annullato/);assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'300');passed++;
}
await reset();await pay(a,key(4),300);await a.exec('begin');await pay(a,key(5),700);const race=schedule(b,key(6),200);const outcome=race.then(()=>null,e=>e);await blocked(race);await a.exec('commit');assert.match((await outcome).message,/prima scadenza|residuo/);passed++;
await reset();await pay(a,key(40),300);await a.exec('begin');await schedule(a,key(41),200);
await b.exec('reset role');await b.query('insert into public.bank_reconciliations(id,company_id,invoice_id,matched_amount)values($1,$2,$3,700)',[key(42),C,I]);await identity(b);
const bank=b.query('insert into public.invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,created_by,reference)values($1,$2,700,$3,$4,$5,$6)',[I,C,'2026-01-03','bank_transfer',U,'recon:'+key(42)]);const bankResult=bank.then(()=>null,e=>e);await blocked(bank);await a.exec('commit');assert.match((await bankResult).message,/residuo/);passed++;
await reset();await assert.rejects(()=>schedule(a,key(7),100,S2),/prima scadenza/);await assert.rejects(()=>a.query(`select private.commercial_raw_rpc_${ids['1025008']}($1,100,$2,$3,null,$4,$5)`,[S,'contanti','2026-01-03','cassa',key(8)]),/permission denied/);passed++;
await reset();await a.exec("select set_config('app.hidden','"+I+"',false)");await assert.rejects(()=>schedule(a,key(9)),/canonico|Accesso|Fattura|Non hai|permission denied/);await assert.rejects(()=>a.query('select public.scadenza_incassi_registrati($1)',[S]),/non disponibile/);await a.exec("select set_config('app.hidden','',false)");passed++;
await reset();await assert.rejects(()=>a.query("select public.mark_scadenza_paid_con_richiesta($1,100,'contanti','2026-01-03',null,'cassa',null)",[S]),e=>e.code==='22023');passed++;
if(restrictedSixArg){
 await assert.rejects(()=>a.query("select public.mark_scadenza_paid($1,100,'contanti','2026-01-03',null,'cassa')",[S]),e=>e.code==='42501');
 assert.equal((await a.query('select count(*)::int n from public.invoice_payments')).rows[0].n,0);
}else{await a.query("select public.mark_scadenza_paid($1,100,'contanti','2026-01-03',null,'cassa')",[S]);assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'100');}passed++;
await reset();await a.exec("select set_config('app.restricted','on',false)");await pay(a,key(50),300);await schedule(a,key(51),200);await a.query('select public.annulla_incasso_scadenza($1)',[S]);assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'300');passed++;
await a.exec('reset role');await assert.rejects(()=>a.query(`select private.commercial_raw_rpc_${ids['1025008']}($1,100,$2,$3,null,$4,$5)`,[S,'contanti','2026-01-03','cassa',key(52)]),e=>e.code==='42501');passed++;
console.log(JSON.stringify({passed,restrictedSixArg:process.env.EIC_QA_RESTRICTED_SIX_ARG==='1',nativeConcurrentConnections:2,scope:'Exact100/16/18 and captured commercial dispatcher/raw/rls SQL; synthetic source/PN schema; full-history required separately'}));
}finally{await a.close();await b.close();cl.stop();}
