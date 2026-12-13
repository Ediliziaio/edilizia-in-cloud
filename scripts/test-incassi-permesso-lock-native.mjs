/** Native exact candidate SQL, with the source invoices SELECT/UPDATE policies
 * split as in the catalog: collection=true but invoice-management=false. */
import assert from'node:assert/strict';
import{readFileSync}from'node:fs';
import{startQaCluster}from'./test-ciclo-passivo-pg-driver.mjs';
import{prepareScheduleQa}from'./scadenza-imported-qa-schema.mjs';
const cl=startQaCluster(),a=cl.connect(),b=cl.connect();
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001',I='30000000-0000-4000-a000-000000000001',S='50000000-0000-4000-a000-000000000001';
const key=n=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;let passed=0;
async function identity(db){await db.exec('reset role');await db.query("select set_config('app.uid',$1,false),set_config('app.edit','on',false),set_config('app.readonly','off',false),set_config('app.manage','off',false),set_config('app.restricted','on',false)",[U]);await db.exec('set role authenticated');}
async function reset(provider='xml_import'){await a.exec('reset role');await a.exec('truncate private.scadenza_incassi_richieste,private.incassi_importati_richieste,public.invoice_payments,public.prima_nota_entries,public.prima_nota_test,public.scadenze,public.invoices');await a.query('insert into public.invoices(id,company_id,total,external_provider)values($1,$2,1000,$3)',[I,C,provider]);await a.query("insert into public.scadenze(id,company_id,invoice_id,amount,paid_amount,status,direction,due_date)values($1,$2,$3,1000,0,'da_pagare','entrata','2026-01-01')",[S,C,I]);await identity(a);await identity(b);}
async function pay(db,k,amount=300){return(await db.query('select public.registra_incasso_importato_idempotente($1,$2,$3,$4,$5,$6)x',[C,I,k,amount,'2026-01-03','cash'])).rows[0].x;}
async function schedule(k,amount=200){return(await a.query("select public.mark_scadenza_paid_con_richiesta($1,$2,'contanti','2026-01-03',null,'cassa',$3)x",[S,amount,k])).rows[0].x;}
async function denied(fn){await assert.rejects(fn,e=>e.code==='42501');}
try{
await prepareScheduleQa(a);await a.exec(readFileSync('supabase/migrations/20290811200000_incassi_annullo_ordine_lock.sql','utf8'));
await a.exec(`drop policy source on public.invoices;
create policy source_select on public.invoices for select to authenticated using(company_id='${C}'and id::text<>coalesce(nullif(current_setting('app.hidden',true),''),'none'));
create policy source_update on public.invoices for update to authenticated using(company_id='${C}'and current_setting('app.manage',true)='on')with check(company_id='${C}'and current_setting('app.manage',true)='on');
create function public.utente_bloccato()returns boolean language sql as $$select false$$;
create function public.utente_e_cliente_esterno()returns boolean language sql as $$select false$$;
create table private.qa_collection_revocation(company_id uuid primary key,enabled boolean);insert into private.qa_collection_revocation values('${C}',true);
create or replace function public.puo_incassare_fatture(uuid)returns boolean language sql stable security definer as $$select public.user_can_access_company($1)and current_setting('app.edit',true)<>'off'and exists(select 1 from private.qa_collection_revocation q where q.company_id=$1 and enabled)$$;`);
await reset();assert.equal((await a.query('select public.puo_incassare_fatture($1)x',[C])).rows[0].x,true);assert.equal((await a.query('select count(*)::int n from public.invoices where id=$1',[I])).rows[0].n,1);
await assert.rejects(()=>pay(a,key(1)),e=>e.code==='23514');await denied(()=>schedule(key(2)));passed++;
const sql=readFileSync('supabase/migrations/20290811210000_incassi_lock_fattura_permesso_finito.sql','utf8');await a.exec('reset role');await a.exec(sql);await a.exec(sql);passed++;
for(const provider of['xml_import','fattureincloud']){
 await reset(provider);const p=await pay(a,key(3));await schedule(key(4));assert.equal((await a.query('select sum(amount)::text x from public.invoice_payments')).rows[0].x,'500');
 await a.query('select public.annulla_pagamento_importata($1)',[p.pagamento_id]);await a.query('select public.annulla_incasso_scadenza($1)',[S]);assert.equal((await a.query('select count(*)::int n from public.invoice_payments')).rows[0].n,0);assert.equal((await a.query('select count(*)::int n from public.prima_nota_entries')).rows[0].n,0);passed++;
}
await reset();await a.exec("select set_config('app.hidden','"+I+"',false)");await denied(()=>pay(a,key(5)));await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,$2)',[C,I]));await a.exec("select set_config('app.hidden','',false)");passed++;
await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,$2)',['10000000-0000-4000-a000-000000000002',I]));await denied(()=>a.query('select private.incasso_importato_blocca_fattura(null,$1)',[I]));await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,null)',[C]));passed++;
await a.exec("select set_config('app.readonly','on',false)");await denied(()=>pay(a,key(6)));await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,$2)',[C,I]));await a.exec("select set_config('app.readonly','off',false)");passed++;
// Native wait followed by a persisted permission revocation in another tx.
await a.exec('reset role');await a.exec('begin');await a.query('select 1 from public.invoices where id=$1 for update',[I]);
const waiting=b.query('select private.incasso_importato_blocca_fattura($1,$2)',[C,I]);const outcome=waiting.then(()=>null,e=>e);let done=false;waiting.then(()=>done=true,()=>done=true);await new Promise(r=>setTimeout(r,150));assert.equal(done,false);await a.query('update private.qa_collection_revocation set enabled=false where company_id=$1',[C]);await a.exec('commit');assert.equal((await outcome).code,'42501');passed++;
// Guard rejects source drift and client privilege expansion, without replacing them.
await a.exec('begin');await a.exec("create or replace function public.registra_incasso_importato_idempotente(p_company uuid,p_invoice uuid,p_key uuid,p_importo numeric,p_data date,p_metodo text)returns jsonb language plpgsql security invoker set search_path=''as $$begin return '{}'::jsonb;end$$;");await assert.rejects(()=>a.exec(sql),/EIC_INCASSO_LOCK_GUARD/);await a.exec('rollback');passed++;
await a.exec('begin');await a.exec('grant execute on function private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)to anon');await assert.rejects(()=>a.exec(sql),/EIC_INCASSO_LOCK_GUARD/);await a.exec('rollback');passed++;
await a.exec('begin');await a.exec("create or replace function private.incasso_importato_blocca_fattura(p_company uuid,p_invoice uuid)returns void language plpgsql security definer set search_path=''as $$begin null;end$$;");await assert.rejects(()=>a.exec(sql),/EIC_INCASSO_LOCK_GUARD/);await a.exec('rollback');passed++;
await identity(a);await a.exec("select set_config('app.uid','',false)");await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,$2)',[C,I]));passed++;
await a.exec('reset role');await a.query('update private.qa_collection_revocation set enabled=true where company_id=$1',[C]);await a.exec("create or replace function public.utente_bloccato()returns boolean language sql stable as $$select case current_setting('app.blocked',true)when 'null'then null when 'on'then true else false end$$;");await identity(a);
for(const state of['on','null']){await a.query("select set_config('app.blocked',$1,false)",[state]);await denied(()=>a.query('select private.incasso_importato_blocca_fattura($1,$2)',[C,I]));}passed++;
console.log(JSON.stringify({passed,before:'invoice management policy denies billing-only writes',after:'collection-only XML/FIC registration and cancellation under native INSERT/DELETE policies',production:false,fullHistoryRequired:true}));
}finally{await a.close();await b.close();cl.stop();}
