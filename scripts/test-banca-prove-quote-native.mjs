import { readFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const container=process.env.EIC_TEST_PG_CONTAINER;
const socket=process.env.EIC_TEST_PG_SOCKET;
if(!container&&!socket)throw Error('Serve un PostgreSQL di collaudo isolato, nessuna connessione di produzione è ammessa');
if(socket&&!/^\/private\/tmp\/eic-banca-quotes-[a-zA-Z0-9_-]+$/.test(socket))throw Error('Socket di collaudo non riconosciuto');
if(container&&!/^eic-[a-zA-Z0-9_-]+$/.test(container))throw Error('Container di collaudo non riconosciuto');
const db='eic_banca_quote_test';
const user=container?'supabase_admin':(process.env.EIC_TEST_PG_USER||'supabase_admin');
function command(database=db){const a=['-U',user,'-d',database,'-At','-v','ON_ERROR_STOP=1'];return container?['docker',['exec','-i',container,'psql',...a]]:['/opt/homebrew/opt/postgresql@17/bin/psql',['-h',socket,...a]];}
function run(sql,database=db){const [cmd,args]=command(database);return execFileSync(cmd,args,{input:sql,encoding:'utf8',maxBuffer:2**22}).trim();}
function concurrent(sql){const [cmd,args]=command();return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);const timer=setTimeout(()=>{p.kill();reject(Error('Timeout prova concorrenza'));},20000);p.on('error',reject);p.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});p.stdin.end(sql);});}
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const company=id(1),actor=id(3),account=id(4),bill=id(10),invoice=id(11);
const context=`select set_config('test.company','${company}',false),set_config('test.user','${actor}',false),set_config('test.role','authenticated',false),set_config('test.readonly','false',false);`;
run(`create database ${db};`,'postgres');
try{
 const fixture='src/test/fixtures/bancaQuote/';
 run(readFileSync(fixture+'schema.sql','utf8').replace('create role anon;create role authenticated;create role service_role;',''));
 run(readFileSync(fixture+'support.sql','utf8'));
 for(const name of ['commercial_raw_rpc_1129314','commercial_raw_rpc_1186187','commercial_raw_rpc_1159044','fornitore_registra_quota_banca','fornitore_scollega_quota_banca','tes_classifica'])run(readFileSync(fixture+name+'.sql','utf8'));
 const migration=readFileSync('supabase/migrations/20290810100000_banca_prove_multiple_e_quote_contabili.sql','utf8');run(migration);run(migration);
 run(context+`insert into companies(id) values('${company}');insert into bank_accounts(id,company_id,account_name,display_name) values('${account}','${company}','Banca test','Banca test');
 insert into invoices(id,company_id,invoice_number,total,paid_amount,status,issue_date) values('${invoice}','${company}','F-200',100,100,'paid','2026-01-01');
 insert into documenti_fiscali_elenco_operativo(id,company_id,numero,totale_da_pagare,importo_pagato,stornato,stato,tipo,origine) values('${invoice}','${company}','F-200',100,100,0,'pagata','fattura','importata');`);
 function bank(n,amount){run(`insert into bank_transactions(id,company_id,account_id,amount,booking_date,transaction_type,status,currency) values('${id(n)}','${company}','${account}',${amount},'2026-02-01','${amount>0?'credit':'debit'}','booked','EUR');`);}
 function proof(n,amount,delay=false){return `begin;${context}select riconcilia_movimento_su_documenti('${id(n)}','[{"tipo":"prova_fattura","id":"${invoice}","importo":${amount}}]',null);${delay?'select pg_sleep(0.3);':''}commit;`;}
 bank(20,40);bank(21,60);
 const ok=await Promise.all([concurrent(proof(20,40,true)),concurrent(proof(21,60))]);assert(ok.every(r=>r.code===0),JSON.stringify(ok));assert.equal(run('select sum(matched_amount)::text from bank_reconciliations'),'100');
 assert.equal(run('select count(*) from invoice_payments'),'0');
 run('truncate bank_reconciliations,bank_transactions;');bank(20,60);bank(21,50);
 const capped=await Promise.all([concurrent(proof(20,60,true)),concurrent(proof(21,50))]);assert.equal(capped.filter(r=>r.code===0).length,1);assert(capped.some(r=>/superano/.test(r.err)));assert(Number(run('select sum(matched_amount) from bank_reconciliations'))<=100);
 run('truncate bank_reconciliations,bank_transactions;');
 const codes=['05.01','20.01','13.10','05.10','13.04','06.01','30.01','13.12'];
 for(const [i,c]of codes.entries())run(`insert into contabilita_conti(id,company_id,codice,codice_standard,descrizione,natura,movimentabile,attivo)values('${id(100+i)}','${company}','${c}','${c}','${c==='06.01'?'Banca test':c}','${c==='06.01'?'attivo':'passivo'}',true,true);`);
 run(context+`insert into fatture_ricevute(id,company_id,numero_fattura,data_fattura,totale_documento,netto_a_pagare,ritenuta_importo,tipo_documento,stato) values('${bill}','${company}','F-100','2026-01-01',100,100,0,'TD01','contabilizzata');
 select contabilita_inserisci_scrittura('${company}','2026-01-01','Fattura ricevuta','Fornitore',null,null,'[{"conto_id":"${id(106)}","dare":100},{"conto_id":"${id(104)}","avere":100}]','fattura_ricevuta','${bill}',null);`);
 bank(30,-40);run(`insert into bank_reconciliations(id,company_id,transaction_id,fattura_ricevuta_id,matched_amount,ripartita,payment_source) values('${id(1030)}','${company}','${id(30)}','${bill}',40,true,'{"tipo":"quota_fornitore","contabilita_quote_versione":1}');`);
 const gen=`begin;${context}select contabilita_genera_da_documenti('${company}',2026,'${bill}');select pg_sleep(0.1);commit;`;
 const generated=await Promise.all([concurrent(gen),concurrent(gen)]);assert(generated.every(r=>r.code===0&&!/"errori": \[[^\]]+\]/.test(r.out)),JSON.stringify(generated));
 assert.equal(run("select count(*) from contabilita_scritture where origine='pagamento_banca'"),'1');
 run(`update bank_reconciliations set unmatched_at=now() where id='${id(1030)}';`);
 const reversed=await Promise.all([concurrent(gen),concurrent(gen)]);assert(reversed.every(r=>r.code===0));
 assert.equal(run("select count(*) from contabilita_scritture where origine='storno'"),'1');
 assert.equal(run('select sum(dare)-sum(avere) from contabilita_righe'),'0.00');
 console.log('PASS PostgreSQL nativo: prove concorrenti, tetto aggregato, nessun incasso duplicato, generazioni e storni simultanei idempotenti.');
} finally {run(`drop database ${db} with(force);`,'postgres');}
