/** Disposable PostgreSQL17, synthetic rows, real SQL bodies and two authenticated sessions.
 * No provider/AI/production connection. All fixture dependencies are versioned source files. */
import assert from 'node:assert/strict';
import {readFileSync,rmSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';

const root=process.cwd(),proposal='supabase/migrations/20290728100000_prima_nota_manuale_atomica.sql';
if(!existsSync(proposal))throw new Error('Backend proposal not ready; no cluster started');
const clusterRoot=resolve(process.env.EIC_QA_CLUSTER_ROOT??root);
const cluster=startQaCluster(clusterRoot),db=cluster.connect(),a=cluster.connect(),b=cluster.connect();
const id=n=>`e1000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [CO,OTHER,U,U2,BANK,BANK2,FOREIGNBANK,ORD,SUP,INV,FOREIGNINV,PLAN,RATA]=[1,2,3,4,5,6,7,8,9,10,11,12,13].map(id);
const report={productionAccess:false,providerCalls:0,paidAiCalls:0,data:'Entirely synthetic',sources:[],results:[],boundaries:[
 'Auth and memberships are fixture claims; real repository RLS runs as role authenticated, never owner.',
 'Real current catalog functions are copied into a reviewed source-only fixture; no runtime dependency on private snapshots.',
 'Invoice ledger, account guards, canonical delete and proposal execute real SQL. No external FIC service or full fiscal ledger is simulated.',
 'Legacy exclusion tests cover representative INSERT shapes and real installment guards, not every UI or complete split RPC.',
]};
const source=path=>{const s=readFileSync(path,'utf8');report.sources.push({path,sha256:createHash('sha256').update(s).digest('hex')});return s;};
function functionSql(sql,name){
 const match=new RegExp(`create\\s+or\\s+replace\\s+function\\s+${name.replaceAll('.','\\.')}\\s*\\(`,'i').exec(sql);assert(match,`Missing real function ${name}`);
 const rest=sql.slice(match.index),tag=/\bas\s+(\$[a-zA-Z0-9_]*\$)/i.exec(rest);assert(tag,`Missing dollar body ${name}`);
 const end=rest.indexOf(tag[1],tag.index+tag[0].length);assert(end>=0);return rest.slice(0,end+tag[1].length)+';';
}
const rows=async(sql,params=[]) => (await db.query(sql,params)).rows;
const count=async(table='prima_nota_entries')=>Number((await rows(`select count(*) n from public.${table}`))[0].n);
const base=(extra={})=>({direction:'uscita',category:'altro',description:'Pagamento sintetico',amount:40,entry_date:'2026-12-01',payment_method:'bonifico',account_label:'Conto sintetico',bank_account_id:BANK,...extra});
const call=async(client,request,data=base(),opts={})=>(await client.query('select public.prima_nota_registra_manuale($1,$2,$3,$4,$5,$6) result',[opts.company??CO,request,data,opts.fingerprint??null,opts.confirm??false,opts.preview??false])).rows[0].result;
async function actor(client,extra={}){
 await client.exec('reset role');
 for(const [k,v] of Object.entries({user:U,company:CO,admin:'true',pn:'true',billing:'true',invoice_update:'true',blocked:'false',readonly:'false',accountant:'false',role:'user',...extra}))await client.query('select set_config($1,$2,false)',[`test.${k}`,String(v)]);
 await client.exec("set role authenticated;set statement_timeout='5s';set lock_timeout='4s'");
}
async function reset(){
 await Promise.all([a.exec('rollback'),b.exec('rollback')]);
 await db.exec('truncate public.prima_nota_entries,public.prima_nota_cancellazioni,public.invoice_payments,public.invoices,public.order_installments,public.prima_nota_gruppi cascade');
 await db.query("insert into public.invoices(id,company_id,total,paid_amount,status,invoice_number)values($1,$2,100,0,'issued','SYNTH-1'),($3,$4,100,0,'issued','OTHER-SYNTH')",[INV,CO,FOREIGNINV,OTHER]);
 await actor(a);await actor(b,{user:U2});
}
async function check(name,run){report.currentCase=name;await reset();await run();report.results.push({name,status:'PASS'});delete report.currentCase;}
async function rejected(run,pattern){await assert.rejects(run,pattern);}
async function waitLock(pid){
 const until=Date.now()+1500;
 while(Date.now()<until){if((await rows("select wait_event_type from pg_stat_activity where pid=$1",[pid]))[0]?.wait_event_type==='Lock')return;await new Promise(r=>setTimeout(r,15));}
 throw new Error('Second real session did not wait for a database lock');
}
async function overlap(firstReq,secondReq,firstData=base(),secondData=firstData){
 const pid=Number((await b.query('select pg_backend_pid() pid')).rows[0].pid);
 await a.exec('begin');const first=await call(a,firstReq,firstData);
 const pending=call(b,secondReq,secondData).then(value=>({value}),error=>({error}));
 await waitLock(pid);await a.exec('commit');const next=await pending;
 if(next.error)throw next.error;return [first,next.value];
}
try{
 await db.exec(source('src/test/fixtures/prima-nota-manuale-atomica-schema.sql'));
 const policySource=source('supabase/migrations/20280926180704_amministratore_di_quale_azienda_4_preventivi_e_finanza.sql');
 const policies=policySource.slice(policySource.indexOf('-- invoice_payments'),policySource.indexOf('-- tariffa_costi_varianti'));assert(policies.includes('prima_nota_tenant_insert'));await db.exec(policies);
 await db.exec("create policy fixture_invoice_update on public.invoices as restrictive for update to authenticated using(coalesce(current_setting('test.invoice_update',true),'true')='true') with check(coalesce(current_setting('test.invoice_update',true),'true')='true')");
 const cancelSource=source('supabase/migrations/20290421121000_prima_nota_elimina_registrazione.sql');await db.exec(cancelSource.slice(0,cancelSource.indexOf('create or replace function public.prima_nota_elimina_registrazione')));
 // Current catalog's restrictive blocked-user policy also protects direct DML.
 for(const table of ['prima_nota_entries','invoice_payments','prima_nota_cancellazioni'])await db.exec(`create policy blocco_utente_bloccato on public.${table} as restrictive to authenticated using(not(select public.utente_bloccato())) with check(not(select public.utente_bloccato()))`);
 const catalog=source('src/test/fixtures/prima-nota-manuale-atomica-catalogo.sql');await db.exec(catalog);
 const old=source('supabase/migrations/20290211140000_prima_nota_modifica.sql');await db.exec(functionSql(old,'public.prima_nota_modificabile'));
 const deleteSource=source('supabase/migrations/20290420102000_scadenze_manuali_modifica_annullo.sql');await db.exec(functionSql(deleteSource,'public.prima_nota_elimina'));
 await db.exec(`create trigger trg_update_invoice_on_payment after insert or update or delete on public.invoice_payments for each row execute function public.fn_update_invoice_on_payment();
 create trigger trg_invoice_payments_update after insert or update or delete on public.invoice_payments for each row execute function public.trg_update_paid_amount();
 create trigger z_prima_nota_ponte_pagamento after insert or update on public.invoice_payments for each row execute function private.prima_nota_ponte_pagamento();
 create trigger z_prima_nota_ponte_pagamento_elimina before delete on public.invoice_payments for each row execute function private.prima_nota_ponte_pagamento();
 create trigger a_prima_nota_conto_stessa_azienda before insert or update of company_id,bank_account_id,conto_liquidita_id,bank_transaction_id,account_label on public.prima_nota_entries for each row execute function private.prima_nota_conto_stessa_azienda();
 create trigger a_prima_nota_pagamento_stessa_azienda before insert or update of invoice_payment_id,invoice_id,company_id,amount,entry_date on public.prima_nota_entries for each row execute function private.prima_nota_pagamento_stessa_azienda();
 alter table public.order_installments add column documento_fiscale_id uuid,add column invoice_id uuid,add column type text default 'deposit',add column position integer default 1;
 create table public.ordini_variazione(id uuid,order_id uuid,company_id uuid,status text,impatto_economico numeric,offline_signed_on date,firmato_il timestamptz,approval_recorded_at timestamptz,richiesto_il timestamptz,created_at timestamptz);`);
 await db.exec(source('supabase/migrations/20290502081600_rata_incasso_prima_nota_coerenti.sql'));
 await db.exec(source('supabase/migrations/20290109101010_sola_lettura_dati_aziendali.sql'));
 await db.exec('grant usage on schema public,private,auth to authenticated;grant select,insert,update,delete on all tables in schema public to authenticated;revoke update,delete on public.prima_nota_cancellazioni from authenticated');
 await db.query('insert into public.companies values($1),($2)',[CO,OTHER]);
 await db.query("insert into public.bank_accounts(id,company_id,display_name)values($1,$2,'Conto sintetico'),($3,$2,'Secondo conto'),($4,$5,'Conto estraneo')",[BANK,CO,BANK2,FOREIGNBANK,OTHER]);
 await db.query("insert into public.orders(id,company_id,order_code)values($1,$2,'SYNTH-ORDER')",[ORD,CO]);
 await db.query("insert into public.suppliers(id,company_id,name)values($1,$2,'SYNTH-SUPPLIER')",[SUP,CO]);
 await db.query("insert into public.contabilita_conti(id,company_id,codice,descrizione)values($1,$2,'06.01','Banca sintetica')",[PLAN,CO]);

 await reset();
 for(const client of [a,b])await client.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,bank_account_id)values($1,'uscita',40,'2026-12-01','Baseline doppia',$2)",[CO,BANK]);
 assert.equal(await count(),2);report.baseline={duplicateRawManualRows:2,requestReceipts:0};
 if(process.argv.includes('--bootstrap-only'))console.log(JSON.stringify(report,null,2));
 else {
 await reset();await db.exec(source(proposal));
 const contract={functions:await rows("select n.nspname schema,p.proname name,p.oid::regprocedure::text signature,md5(pg_get_functiondef(p.oid)) hash,pg_get_userbyid(p.proowner) owner,p.proacl::text acl,p.prosecdef security_definer,case when p.proname='prima_nota_manuale_legacy_protetta' then pg_get_functiondef(p.oid) end definition,case when p.proname='prima_nota_manuale_legacy_protetta' then md5(replace(pg_get_functiondef(p.oid),'SELECT false','SELECT true')) end legacy_true_hash from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname like 'prima_nota_manuale_%' or p.proname='prima_nota_registra_manuale' order by signature"),triggers:await rows("select tgrelid::regclass::text relation,tgname,md5(pg_get_triggerdef(oid,false)) hash,pg_get_triggerdef(oid,false) definition from pg_trigger where not tgisinternal and(tgname like '%prima_nota_manuale%') order by relation,tgname")};
 const metadataDir=resolve(clusterRoot,'.tmp/prima-nota-manuale-atomica');
 mkdirSync(metadataDir,{recursive:true,mode:0o700});writeFileSync(resolve(metadataDir,'contract.json'),JSON.stringify(contract,null,2),{mode:0o600});
 if(process.argv.includes('--metadata-only'))console.log(JSON.stringify(contract,null,2));
 else {
 await check('fase_base_preserva_client_precedente_senza_ricevuta',async()=>{
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,false);
  await a.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,bank_account_id)values($1,'uscita',40,'2026-12-01','Client precedente',$2)",[CO,BANK]);
  assert.equal(await count(),1);
 });
 const activation=existsSync('supabase/migrations/20290728101000_prima_nota_manuale_attiva_guardia.sql')?'supabase/migrations/20290728101000_prima_nota_manuale_attiva_guardia.sql':'docs/sql-proposte/prima-nota-manuale-attiva-guardia.sql';
 const platform='supabase/migrations/20290728100500_prima_nota_manuale_privilegi_piattaforma.sql';
 await check('default_privileges_piattaforma_normalizzati_senza_ampliare_permessi',async()=>{
  const sig='public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)';
  await db.exec("create role supabase_admin superuser nologin;create role postgres nologin");
  await db.exec(`alter function ${sig} owner to supabase_admin;set role supabase_admin`);
  await db.exec(`grant execute on function ${sig} to postgres`);
  await rejected(()=>db.exec(source(activation)),/Owner\/ACL cambiati per public.prima_nota_registra_manuale/);
  await db.exec('rollback');
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,false);
  await db.exec(source(platform));
  assert.equal((await rows(`select has_function_privilege('postgres','${sig}','EXECUTE') access`))[0].access,false);
  const normalized=await rows(`select md5(pg_get_functiondef('${sig}'::regprocedure)) hash,pg_get_userbyid(proowner) owner,proacl::text acl from pg_proc where oid='${sig}'::regprocedure`);
  assert.equal(normalized[0].owner,'supabase_admin');assert.equal(normalized[0].hash,'91516ddd82bd88d2cc2ef685464a146a');
  await db.exec(source(platform));
  assert.deepEqual(await rows(`select md5(pg_get_functiondef('${sig}'::regprocedure)) hash,pg_get_userbyid(proowner) owner,proacl::text acl from pg_proc where oid='${sig}'::regprocedure`),normalized);
  await db.exec(`grant execute on function ${sig} to anon`);
  await rejected(()=>db.exec(source(platform)),/ACL|privileg|inattes|sconosciut/i);await db.exec('rollback');
  assert.equal((await rows(`select has_function_privilege('anon','${sig}','EXECUTE') access`))[0].access,true,'Un grant inatteso va segnalato, non corretto alla cieca');
  await db.exec(`revoke execute on function ${sig} from anon`);
  await db.exec(`grant execute on function ${sig} to postgres with grant option`);
  await rejected(()=>db.exec(source(platform)),/ACL|privileg|inattes|sconosciut/i);await db.exec('rollback');
  await db.exec(`revoke grant option for execute on function ${sig} from postgres`);await db.exec(source(platform));
  await db.exec(`reset role;alter function ${sig} owner to qa`);
  await db.exec(source(platform));
  const restored=await rows(`select md5(pg_get_functiondef('${sig}'::regprocedure)) hash,pg_get_userbyid(proowner) owner,proacl::text acl from pg_proc where oid='${sig}'::regprocedure`);
  const original=contract.functions.find(x=>x.signature==='prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)');
  assert.deepEqual(restored,[{hash:original.hash,owner:original.owner,acl:original.acl}]);
 });
 await db.exec(source(activation));
 assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,true);
 await check('anteprima_non_scrive_e_creazione_replay_stesso_UUID',async()=>{
  const req=id(101),p=await call(a,req,base(),{preview:true});assert(p.impronta);assert.equal(await count(),0);
  const saved=await call(a,req);assert.equal(saved.esito,'creata');const again=await call(a,req);assert.equal(again.esito,'gia_registrata');assert.equal(saved.id,again.id);assert.equal(await count(),1);
 });
 await check('billing_senza_update_fattura_preserva_incasso_permesso',async()=>{
  await actor(a,{admin:'false',pn:'true',billing:'true',invoice_update:'false'});
  const unavailable=await a.query('update public.invoices set total=101 where id=$1 returning id',[INV]);
  assert.equal(unavailable.rows.length,0,'Il chiamante non acquisisce diritti UPDATE sul documento');
  const saved=await call(a,id(150),base({direction:'entrata',category:'incasso',invoice_id:INV}));
  assert.equal(saved.esito,'creata');assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);
  assert.equal(Number((await rows('select paid_amount from public.invoices where id=$1',[INV]))[0].paid_amount),40);
 });
 await check('readonly_non_puo_modificare_PN_gia_creata',async()=>{
  const saved=await call(a,id(151));await actor(a,{readonly:'true'});
  await rejected(()=>a.query('update public.prima_nota_entries set description=$1 where id=$2',['Non deve cambiare',saved.id]),/lettura|read|modific/i);
  assert.equal((await rows('select description from public.prima_nota_entries where id=$1',[saved.id]))[0].description,base().description);
 });
 await check('blocked_non_puo_modificare_PN_gia_creata',async()=>{
  const saved=await call(a,id(153));await actor(a,{blocked:'true'});
  const denied=await a.query('update public.prima_nota_entries set description=$1 where id=$2 returning id',['Non deve cambiare',saved.id]);
  assert.equal(denied.rows.length,0);
  assert.equal((await rows('select description from public.prima_nota_entries where id=$1',[saved.id]))[0].description,base().description);
 });
 await check('fattura_provider_storico_ambiguo_non_viene_sommato_arbitrariamente',async()=>{
  await db.query("update public.invoices set external_provider='fattureincloud',paid_amount=40 where id=$1",[INV]);
  await rejected(()=>call(a,id(152),base({direction:'entrata',category:'incasso',invoice_id:INV})),/estern|storic|confront|verifica/i);
  assert.equal(await count(),0);assert.equal(await count('invoice_payments'),0);
 });
 await check('due_sessioni_stessa_richiesta_attendono_e_ritornano_un_solo_ID',async()=>{
  await actor(b,{user:U});
  const [x,y]=await overlap(id(102),id(102));assert.equal(x.esito,'creata');assert.equal(y.esito,'gia_registrata');assert.equal(x.id,y.id);assert.equal(await count(),1);
 });
 await check('stessa_richiesta_altro_attore_non_riusa_ricevuta',async()=>{
  await call(a,id(126));await rejected(()=>call(b,id(126)),/utent|attor|richiest|conflitt|divers/i);assert.equal(await count(),1);
 });
 await check('due_sessioni_bucket_vuoto_request_diverse_non_creano_doppione',async()=>{
  const [x,y]=await overlap(id(103),id(104));assert.equal(x.esito,'creata');assert.equal(y.esito,'da_verificare');assert.equal(await count(),1);assert.equal(y.candidati.length,1);
 });
 await check('conferma_esplicita_aggiornata_consente_pagamento_distinto',async()=>{
  await call(a,id(105));const p=await call(a,id(106),base(),{preview:true});assert.equal(p.candidati.length,1);
  const out=await call(a,id(106),base(),{fingerprint:p.impronta,confirm:true});assert.equal(out.esito,'creata');assert.equal(await count(),2);
 });
 await check('stessa_request_payload_diverso_rifiutato',async()=>{
  await call(a,id(107));await rejected(()=>call(a,id(107),base({description:'Altro pagamento'})),/cambiat|divers|richiest|conflitt/i);assert.equal(await count(),1);
 });
 await check('conti_distinti_non_sono_candidati_identici',async()=>{
  await call(a,id(108));const out=await call(a,id(109),base({bank_account_id:BANK2,account_label:'Secondo conto'}));assert.equal(out.esito,'creata');assert.equal(await count(),2);
 });
 await check('consenso_candidato_modificato_non_vale_piu',async()=>{
  const first=await call(a,id(110));const p=await call(a,id(111),base(),{preview:true});await db.query("update public.prima_nota_entries set description='Modificata',updated_at=clock_timestamp() where id=$1",[first.id]);
  const out=await call(a,id(111),base(),{fingerprint:p.impronta,confirm:true});assert.equal(out.esito,'da_verificare');assert.equal(await count(),1);
 });
 await check('nuovo_candidato_invalida_conferma',async()=>{
  await call(a,id(112));const p=await call(a,id(113),base(),{preview:true});await db.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,bank_account_id,is_auto,auto_source)values($1,'uscita',40,'2026-12-01','Altra fonte',$2,true,'fixture_auto')",[CO,BANK]);
  const out=await call(a,id(113),base(),{fingerprint:p.impronta,confirm:true});assert.equal(out.esito,'da_verificare');assert.equal(await count(),2);
 });
 await check('candidato_stornato_invalida_conferma_e_non_si_ricrea',async()=>{
  const first=await call(a,id(127));const p=await call(a,id(128),base(),{preview:true});
  await db.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,reversal_of,is_auto,auto_source,bank_account_id)values($1,'entrata',40,'2026-12-02','Storno sintetico',$2,true,'fixture_reversal',$3)",[CO,first.id,BANK]);
  const out=await call(a,id(128),base(),{fingerprint:p.impronta,confirm:true});assert.equal(out.esito,'da_verificare');assert.equal(await count(),2);
 });
 await check('candidato_eliminato_invalida_conferma',async()=>{
  const first=await call(a,id(129));const p=await call(a,id(130),base(),{preview:true});await a.query('delete from public.prima_nota_entries where id=$1',[first.id]);
  const out=await call(a,id(130),base(),{fingerprint:p.impronta,confirm:true});assert.equal(out.esito,'da_verificare');assert.equal(await count(),0);
 });
 await check('fault_incasso_rollback_PN_e_ricevuta',async()=>{
  await db.exec("create function private.qa_fault_invoice()returns trigger language plpgsql as $$begin raise exception 'Synthetic invoice fault';end$$;create trigger qa_fault_invoice before insert on public.invoice_payments for each row execute function private.qa_fault_invoice()");
  await rejected(()=>call(a,id(114),base({direction:'entrata',category:'incasso',invoice_id:INV})),/Synthetic invoice fault/);assert.equal(await count(),0);assert.equal(await count('invoice_payments'),0);
  await db.exec('drop trigger qa_fault_invoice on public.invoice_payments;drop function private.qa_fault_invoice()');
  assert.equal((await call(a,id(114),base({direction:'entrata',category:'incasso',invoice_id:INV}))).esito,'creata');assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);
 });
 for(const provider of [null,'xml_import','fattureincloud'])await check(`invoice_${provider??'locale'}_due_amount_concorrenti_no_sovraincasso`,async()=>{
  await db.query('update public.invoices set external_provider=$1 where id=$2',[provider,INV]);
  await a.exec('begin');await call(a,id(115),base({direction:'entrata',category:'incasso',invoice_id:INV,amount:60}));
  const pid=Number((await b.query('select pg_backend_pid() pid')).rows[0].pid),pending=call(b,id(116),base({direction:'entrata',category:'incasso',invoice_id:INV,amount:50})).then(value=>({value}),error=>({error}));
  await waitLock(pid);await a.exec('commit');const out=await pending;assert(out.error||out.value?.esito!=='creata','Concurrent payments exceed invoice residual');assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);
 });
 await check('raw_delete_senza_invoice_archivia_e_retry_non_ricrea',async()=>{
  const req=id(117),saved=await call(a,req);await a.query('delete from public.prima_nota_entries where id=$1',[saved.id]);assert.equal(await count(),0);assert.equal(await count('prima_nota_cancellazioni'),1);
  await rejected(()=>call(a,req),/elimin|annull|cancell/i);assert.equal(await count(),0);
 });
 await check('raw_delete_con_invoice_non_orfana_canonico_elimina_atomico',async()=>{
  const req=id(118),saved=await call(a,req,base({direction:'entrata',category:'incasso',invoice_id:INV}));
  await rejected(()=>a.query('delete from public.prima_nota_entries where id=$1',[saved.id]),/fattur|incass|pagament|origine/i);assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);
  const version=(await rows('select updated_at from public.prima_nota_entries where id=$1',[saved.id]))[0].updated_at;
  await a.query('select public.prima_nota_elimina_registrazione($1,$2)',[saved.id,version]);assert.equal(await count(),0);assert.equal(await count('invoice_payments'),0);assert.equal(await count('prima_nota_cancellazioni'),1);
  await rejected(()=>call(a,req,base({direction:'entrata',category:'incasso',invoice_id:INV})),/elimin|annull|cancell/i);
 });
 await check('modifica_canonica_allinea_pagamento_e_replay_non_sovrascrive',async()=>{
  const req=id(131),initial=base({direction:'entrata',category:'incasso',invoice_id:INV}),saved=await call(a,req,initial);
  await a.query('select public.prima_nota_modifica($1,$2)',[saved.id,base({direction:'entrata',category:'incasso',invoice_id:INV,amount:35,description:'Incasso corretto'})]);
  assert.equal(Number((await rows('select amount from public.prima_nota_entries where id=$1',[saved.id]))[0].amount),35);
  assert.equal(Number((await rows('select amount from public.invoice_payments'))[0].amount),35);
  assert.equal(Number((await rows('select paid_amount from public.invoices where id=$1',[INV]))[0].paid_amount),35);
  const out=await call(a,req,initial);assert.equal(out.esito,'gia_registrata');assert.equal(await count(),1);
  assert.equal(Number((await rows('select amount from public.prima_nota_entries where id=$1',[saved.id]))[0].amount),35);
 });
 await check('raw_update_finanziario_senza_pagamento_fallisce_al_commit',async()=>{
  const saved=await call(a,id(132),base({direction:'entrata',category:'incasso',invoice_id:INV}));await a.exec('begin');
  await a.query('update public.prima_nota_entries set amount=30 where id=$1',[saved.id]);
  await rejected(()=>a.exec('commit'),/incass|pagament|coeren|corrispond|fattur/i);
  assert.equal(Number((await rows('select amount from public.prima_nota_entries where id=$1',[saved.id]))[0].amount),40);
  assert.equal(Number((await rows('select amount from public.invoice_payments'))[0].amount),40);
 });
 await check('raw_delete_solo_invoice_payment_fallisce_al_commit',async()=>{
  await call(a,id(133),base({direction:'entrata',category:'incasso',invoice_id:INV}));await a.exec('begin');
  await a.exec('delete from public.invoice_payments');await rejected(()=>a.exec('commit'),/incass|pagament|coeren|corrispond|fattur/i);
  assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);
 });
 for(const field of ['payment_request_id','payment_payload','company_id'])await check(`identity_${field}_immutabile`,async()=>{
  const out=await call(a,id(119));const sql=field==='payment_request_id'?'payment_request_id=null':field==='payment_payload'?"payment_payload='{}'::jsonb":`company_id='${OTHER}'`;
  await rejected(()=>a.query(`update public.prima_nota_entries set ${sql} where id=$1`,[out.id]),/richiest|identit|ricevut|aziend|modific|violat/i);assert.equal(await count(),1);
 });
 for(const settings of [{blocked:'true'},{readonly:'true'},{company:OTHER},{admin:'false',pn:'false',billing:'false'}])await check(`permessi_negati_${Object.keys(settings).join('_')}`,async()=>{
  await actor(a,settings);await rejected(()=>call(a,id(120)),/permess|access|aziend|autorizz|lettura|visibil/i);assert.equal(await count(),0);
 });
 await check('permesso_PN_senza_billing_non_scrive_incasso_ne_mezza_PN',async()=>{
  await actor(a,{admin:'false',pn:'true',billing:'false'});await rejected(()=>call(a,id(121),base({direction:'entrata',category:'incasso',invoice_id:INV})),/permess|access|incass|policy/i);assert.equal(await count(),0);assert.equal(await count('invoice_payments'),0);
 });
 for(const value of ['NaN','Infinity','-Infinity',0,-1,'40.001'])await check(`importo_invalido_${value}`,async()=>{
  await rejected(()=>call(a,id(122),base({amount:value})),/import|numer|valid|centes|decimal/i);assert.equal(await count(),0);
 });
 for(const extra of [{bank_account_id:FOREIGNBANK},{invoice_id:FOREIGNINV,direction:'entrata'},{supplier_id:id(777)},{order_id:id(778)}])await check(`riferimento_non_autorizzato_${Object.keys(extra)[0]}`,async()=>{
  await rejected(()=>call(a,id(123),base(extra)),/conto|aziend|fattur|fornitor|commess|ordin|visibil|trov|permess/i);assert.equal(await count(),0);
 });
 for(const extra of [{is_auto:true},{auto_source:'bank_alignment'},{created_by:U2},{bank_transaction_id:id(779)},{gruppo_id:id(780)},{installment_id:RATA}])await check(`campo_non_ammesso_${Object.keys(extra)[0]}`,async()=>{
  await rejected(()=>call(a,id(124),base(extra)),/camp|ammess|consent|valid|manual/i);assert.equal(await count(),0);
 });
 await check('legacy_rata_reale_e_quote_costo_ponte_identificati_non_bloccati',async()=>{
  await db.query('insert into public.prima_nota_gruppi(id,company_id)values($1,$2)',[id(881),CO]);
  await db.query('insert into public.company_costs(id,company_id,amount)values($1,$2,20)',[id(882),CO]);
  await db.query('insert into public.documenti_fiscali(id,company_id)values($1,$2)',[id(883),CO]);
  await db.query("insert into public.order_installments(id,order_id,is_paid,paid_date,amount,type)values($1,$2,true,'2026-12-01',40,'deposit')",[RATA,ORD]);
  await a.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,order_id,installment_id,auto_source)values($1,'entrata',40,'2026-12-01','Rata fixture',$2,$3,'order_installment')",[CO,ORD,RATA]);
  for(const [column,value]of [['gruppo_id',id(881)],['cost_id',id(882)],['documento_fiscale_id',id(883)]])await a.query(`insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,${column})values($1,'uscita',20,'2026-12-01','Fonte legacy',$2)`,[CO,value]);
  await db.query("insert into public.bank_transactions(id,company_id,account_id,amount,booking_date)values($1,$2,$3,-20,'2026-12-01')",[id(884),CO,BANK]);
  await a.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,is_auto,auto_source,bank_transaction_id)values($1,'uscita',20,'2026-12-01','Ponte fixture',true,'bank_alignment',$2)",[CO,id(884)]);assert.equal(await count(),5);
 });
 await check('falso_gruppo_senza_parent_non_elude_guardia',async()=>{
  await rejected(()=>a.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,gruppo_id)values($1,'uscita',40,'2026-12-01','Gruppo inventato',$2)",[CO,id(987)]),/foreign key|grupp|origine|manual/i);assert.equal(await count(),0);
 });
 await check('raw_API_marker_valido_crea_anche_invoice_payment_atomico',async()=>{
  const data=base({direction:'entrata',category:'incasso',invoice_id:INV}),req=id(135),p=await call(a,req,data,{preview:true});
  const d=(await a.query('select private.prima_nota_manuale_dati($1) d',[data])).rows[0].d;
  const payload={origine:'prima_nota_manuale_v1',dati:d,impronta:p.impronta,impronta_richiesta:null,conferma:false};
  await a.query("insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,bank_account_id,invoice_id,created_by,payment_request_id,payment_payload,account_label)values($1,'entrata','incasso',$2,40,'2026-12-01','bonifico',$3,$4,$5,$6,$7,'banca')",[CO,data.description,BANK,INV,U,req,payload]);
  assert.equal(await count(),1);assert.equal(await count('invoice_payments'),1);assert.equal(Number((await rows('select paid_amount from public.invoices where id=$1',[INV]))[0].paid_amount),40);
 });
 await check('raw_API_marker_falso_non_elude_snapshot',async()=>{
  const data=base(),req=id(136),p=await call(a,req,data,{preview:true});
  const d=(await a.query('select private.prima_nota_manuale_dati($1) d',[data])).rows[0].d;
  const payload={origine:'prima_nota_manuale_v1',dati:d,impronta:'00000000000000000000000000000000',impronta_richiesta:null,conferma:true};
  assert.notEqual(p.impronta,payload.impronta);
  await rejected(()=>a.query("insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,bank_account_id,created_by,payment_request_id,payment_payload,account_label)values($1,'uscita','altro',$2,40,'2026-12-01','bonifico',$3,$4,$5,$6,'banca')",[CO,data.description,BANK,U,req,payload]),/cambiat|aggiorn|conferma|ricevut|corrispond/i);assert.equal(await count(),0);
 });
 await check('replay_dopo_storno_non_ricrea_e_non_annulla_storno',async()=>{
  const req=id(137),saved=await call(a,req);
  await db.query("insert into public.prima_nota_entries(company_id,direction,amount,entry_date,description,reversal_of,is_auto,auto_source,bank_account_id)values($1,'entrata',40,'2026-12-02','Storno sintetico',$2,true,'fixture_reversal',$3)",[CO,saved.id,BANK]);
  const before=await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id');await call(a,req);assert.deepEqual(await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id'),before);
 });
 for(const fields of ["is_auto=true","is_auto=null","is_auto=false,auto_source='inventata'","is_auto=true,auto_source='order_installment'"])await check(`raw_API_flags_senza_origine_negati_${fields}`,async()=>{
  await rejected(()=>a.exec(`insert into public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,is_auto,auto_source) select '${CO}','uscita','altro','Bypass sintetico',40,'2026-12-01',${fields.includes('is_auto=null')?'null':fields.includes('is_auto=false')?'false':'true'},${fields.includes('inventata')?"'inventata'":fields.includes('order_installment')?"'order_installment'":'null'}`),/manual|origine|richiest|comando|ricevut/i);assert.equal(await count(),0);
 });
 await check('proposta_ripetibile_e_rollback_preserva_tutte_le_righe',async()=>{
  await call(a,id(125));const before=await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id');await db.exec(source(proposal));assert.deepEqual(await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id'),before);
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,true,'Reapply base non disattiva la fase2');
  const rollback='docs/sql-proposte/prima-nota-manuale-atomica-rollback.sql';assert(existsSync(rollback));await rejected(()=>db.exec(source(rollback)),/ricevut|tombstone|uso|forward|richiest/i);await db.exec('rollback');assert.deepEqual(await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id'),before);
  await reset();await db.exec(source(rollback));assert.equal(await count(),0);await db.exec(source(proposal));assert.equal(await count(),0);
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,false);
  await db.exec(source(activation));await db.exec(source(activation));
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,true);
  await call(a,id(140));
  const kept=await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id');
  const deactivate='docs/sql-proposte/prima-nota-manuale-attiva-guardia-rollback.sql';
  await db.exec(source(deactivate));await db.exec(source(deactivate));
  assert.equal((await a.query('select private.prima_nota_manuale_legacy_protetta() active')).rows[0].active,false);
  assert.deepEqual(await rows('select to_jsonb(p) row from public.prima_nota_entries p order by id'),kept);
  await rejected(()=>a.exec('update public.prima_nota_entries set payment_request_id=null'),/ricevut|identit|modific/i);
  await db.exec(source(activation));
 });
 console.log(JSON.stringify(report,null,2));
 }
 }
}catch(error){console.error(JSON.stringify({...report,error:{message:error.message,code:error.code,where:error.where,stack:error.stack}},null,2));process.exitCode=1;}
finally{await Promise.all([a.close(),b.close(),db.close()]);cluster.stop();assert(cluster.folder.startsWith(clusterRoot+'/.tmp/ciclo-passivo-pg-'));rmSync(cluster.folder,{recursive:true,force:true});}
