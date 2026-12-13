/** Exact candidate SQL in an isolated PostgreSQL cluster; no customer database. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
const cluster=startQaCluster(process.env.EIC_QA_CLUSTER_ROOT||process.cwd()),a=cluster.connect(),b=cluster.connect();
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001',I='30000000-0000-4000-a000-000000000001';
const key=n=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;let passed=0;
async function identity(db){await db.exec('reset role');await db.query("select set_config('app.uid',$1,false),set_config('app.edit','on',false),set_config('app.readonly','off',false)",[U]);await db.exec('set role authenticated');}
async function reset(){await a.exec('reset role');await a.exec('truncate private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_test,public.invoices');await a.query('insert into public.invoices(id,company_id,total)values($1,$2,10000)',[I,C]);await identity(a);}
async function pay(db,k,amount=3000){return(await db.query('select public.registra_incasso_importato_idempotente($1,$2,$3,$4,$5,$6)x',[C,I,k,amount,'2026-01-03','cash'])).rows[0].x;}
async function recover(db,k){return(await db.query('select public.recupera_incasso_importato_pendente($1,$2,$3)x',[C,I,k])).rows[0].x;}
async function counts(expected){await a.exec('reset role');const r=(await a.query('select (select count(*)::int from invoice_payments)n,(select count(*)::int from prima_nota_test)pn')).rows[0];assert.deepEqual(r,{n:expected,pn:expected});await identity(a);}
async function blocked(p){let settled=false;p.then(()=>{settled=true},()=>{settled=true});await new Promise(r=>setTimeout(r,100));assert.equal(settled,false,'second connection must wait on real lock');}
try{
 await a.exec(readFileSync('src/test/fixtures/incassi-importati/schema.sql','utf8'));
 await a.exec(readFileSync('src/test/fixtures/incassi-importati/fn-update-invoice-on-payment.sql','utf8'));
 await a.exec(readFileSync('supabase/migrations/20290811100000_incassi_importati_idempotenti.sql','utf8'));await identity(b);
 await reset();await a.exec('begin');const first=await pay(a,key(1));const same=pay(b,key(1));await blocked(same);await a.exec('commit');assert.deepEqual(await same,{...first,replayed:true});await counts(1);passed++;
 await reset();await a.exec('begin');await pay(a,key(2),6000);const excess=pay(b,key(3),6000);const outcome=excess.then(()=>null,e=>e);await blocked(excess);await a.exec('commit');assert.match((await outcome).message,/superiore al residuo/);await counts(1);passed++;
 await reset();await a.exec('begin');assert.equal(await recover(a,key(4)),'non_registrato');const late=pay(b,key(4));const rejected=late.then(()=>null,e=>e);await blocked(late);await a.exec('commit');assert.match((await rejected).message,/precedente chiusa/);await counts(0);passed++;
 await reset();const old=await pay(a,key(5));await a.query('delete from invoice_payments where id=$1',[old.pagamento_id]);await assert.rejects(()=>pay(b,key(5)),/modificato o annullato/);await counts(0);passed++;
 await reset();await a.exec('reset role');await a.query("update public.invoices set external_provider='fattureincloud',total=1000 where id=$1",[I]);await identity(a);
 await a.exec('begin');await pay(a,key(20),300);const ficExcess=pay(b,key(21),800);const ficOutcome=ficExcess.then(()=>null,e=>e);await blocked(ficExcess);await a.exec('commit');assert.match((await ficOutcome).message,/residuo|budget/);await counts(1);await pay(b,key(22),700);await counts(2);passed++;
 await reset();
 await a.exec('reset role');await a.exec(`create function private.fail_ledger()returns trigger language plpgsql as $$begin raise exception 'Injected archive failure';end$$;create trigger fail before insert on private.incassi_importati_richieste for each row execute function private.fail_ledger()`);await identity(a);
 await assert.rejects(()=>pay(a,key(6)),/Injected archive failure/);await counts(0);passed++;
 console.log(JSON.stringify({passed,realConcurrentConnections:2,scope:'Exact candidate SQL, synthetic RLS and accounting fixture; no production writes'}));
}finally{await a.close();await b.close();cluster.stop();}
