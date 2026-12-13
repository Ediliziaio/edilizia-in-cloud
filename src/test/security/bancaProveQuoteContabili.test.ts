import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
const db=new PGlite();
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const company=id(1), other=id(2), user=id(3), account=id(4), bill=id(10), invoice=id(11);
const migration='supabase/migrations/20290810100000_banca_prove_multiple_e_quote_contabili.sql';
const fixture='src/test/fixtures/bancaQuote/';
async function q<T=Record<string,unknown>>(sql:string,args:unknown[]=[]){return (await db.query<T>(sql,args)).rows;}
async function call<T=Record<string,unknown>>(name:string,args:unknown[]=[]){return (await q<{v:T}>(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) v`,args))[0].v;}
async function gen(solo:string|null=null){const r=await call<{errori:string[]}>('contabilita_genera_da_documenti',[company,2026,solo]);expect(r.errori).toEqual([]);return r;}
async function seed(){
 await db.exec(`select set_config('test.company','${company}',false),set_config('test.user','${user}',false),set_config('test.readonly','false',false),set_config('test.role','authenticated',false);
 insert into companies(id) values('${company}'),('${other}');
 insert into bank_accounts(id,company_id,account_name,display_name) values('${account}','${company}','Banca test','Banca test');
 insert into fatture_ricevute(id,company_id,numero_fattura,data_fattura,totale_documento,netto_a_pagare,ritenuta_importo,tipo_documento,stato,cedente_ragione_sociale) values('${bill}','${company}','F-100','2026-01-01',100,100,0,'TD01','contabilizzata','Fornitore test');
 insert into invoices(id,company_id,invoice_number,total,paid_amount,status,issue_date) values('${invoice}','${company}','F-200',100,100,'paid','2026-01-01');
 insert into documenti_fiscali_elenco_operativo(id,company_id,numero,totale_da_pagare,importo_pagato,stornato,stato,tipo,origine,cliente_snapshot) values('${invoice}','${company}','F-200',100,100,0,'pagata','fattura','importata','{"ragione_sociale":"Cliente test"}');`);
 const codes=['05.01','20.01','13.10','05.10','13.04','06.01','30.01','13.12'];
 for(const [i,c] of codes.entries())await q(`insert into contabilita_conti(id,company_id,codice,codice_standard,descrizione,natura,movimentabile,attivo) values($1,$2,$3,$3,$4,$5,true,true)`,[id(100+i),company,c,c==='06.01'?'Banca test':c,c==='06.01'?'attivo':'passivo']);
 await call('contabilita_inserisci_scrittura',[company,'2026-01-01','Fattura ricevuta','Fornitore test','F-100','2026-01-01',JSON.stringify([{conto_id:id(106),dare:100},{conto_id:id(104),avere:100}]),'fattura_ricevuta',bill,null]);
}
async function bank(n:number,amount:number,date='2026-02-01',tenant=company){await q(`insert into bank_transactions(id,company_id,account_id,amount,booking_date,transaction_type,status,currency,description) values($1,$2,$3,$4,$5,$6,'booked','EUR','Causale verificata')`,[id(n),tenant,account,amount,date,amount>0?'credit':'debit']);return id(n);}
async function proof(tx:string,amount:number,doc=invoice){return call('riconcilia_movimento_su_documenti',[tx,JSON.stringify([{tipo:'prova_fattura',id:doc,importo:amount}]),'Prova test']);}
async function quota(n:number,amount:number,date:string,version=true){const tx=await bank(n,-amount,date);const rec=id(n+1000);await q(`insert into bank_reconciliations(id,company_id,transaction_id,fattura_ricevuta_id,matched_amount,ripartita,payment_source) values($1,$2,$3,$4,$5,true,$6)`,[rec,company,tx,bill,amount,JSON.stringify({tipo:'quota_fornitore',...(version?{contabilita_quote_versione:1}:{})})]);return rec;}
async function balances(){return q<{dare:string;avere:string}>(`select coalesce(sum(dare),0) dare,coalesce(sum(avere),0) avere from contabilita_righe`);}
async function liveQuotes(){return q<{id:string;data_registrazione:string;origine_id:string}>(`select id,data_registrazione::text,origine_id from contabilita_scritture s where origine='pagamento_banca' and not exists(select 1 from contabilita_scritture z where z.storno_di=s.id) order by data_registrazione,origine_id`);}
beforeAll(async()=>{
 await db.exec(await readFile(fixture+'schema.sql','utf8'));
 await db.exec(await readFile(fixture+'support.sql','utf8'));
 for(const name of ['commercial_raw_rpc_1129314','commercial_raw_rpc_1186187','commercial_raw_rpc_1159044','fornitore_registra_quota_banca','fornitore_scollega_quota_banca','tes_classifica'])await db.exec(await readFile(fixture+name+'.sql','utf8'));
 // Reproduce the actual pre-fix failure, not a mirrored TypeScript algorithm.
 await seed();const a=await bank(20,40),b=await bank(21,60);await proof(a,40);await expect(proof(b,60)).rejects.toThrow(/già un movimento/);
 const metadata=await q(`select oid,proacl::text,prosecdef,proconfig from pg_proc where proname in('riconcilia_movimento_su_documenti','bank_candidati_movimento','contabilita_genera_da_documenti','fornitore_registra_quota_banca','tes_classifica') order by oid`);
 await db.exec(await readFile(migration,'utf8'));await db.exec(await readFile(migration,'utf8'));
 expect(await q(`select oid,proacl::text,prosecdef,proconfig from pg_proc where proname in('riconcilia_movimento_su_documenti','bank_candidati_movimento','contabilita_genera_da_documenti','fornitore_registra_quota_banca','tes_classifica') order by oid`)).toEqual(metadata);
},60000);
beforeEach(async()=>{await db.exec(`truncate ${['companies','bank_accounts','bank_transactions','bank_reconciliations','fatture_ricevute','invoices','documenti_fiscali','documenti_fiscali_elenco_operativo','invoice_payments','contabilita_scritture','contabilita_righe','contabilita_conti','contabilita_esercizi','prima_nota_entries','rate_fornitori','company_costs','scadenze'].join(',')}`);await seed();});
afterAll(()=>db.close());
describe('Prove multiple e pagamenti parziali — funzioni PostgreSQL reali',()=>{
 it('collega due bonifici senza cambiare fattura o duplicare incassi',async()=>{const a=await bank(20,40),b=await bank(21,60);await proof(a,40);await proof(b,60);expect((await q('select count(*)::int n from bank_reconciliations'))[0].n).toBe(2);expect((await q('select count(*)::int n from invoice_payments'))[0].n).toBe(0);expect((await q('select paid_amount::text a,status from invoices'))[0]).toEqual({a:'100',status:'paid'});});
 it('rifiuta retry e totale eccedente, conserva le quote già confermate',async()=>{const a=await bank(20,60),b=await bank(21,50);await proof(a,60);await expect(proof(a,60)).rejects.toThrow(/già|restano/);await expect(proof(b,50)).rejects.toThrow(/superano/);expect((await q('select sum(matched_amount)::text n from bank_reconciliations'))[0].n).toBe('60');});
 it('non tratta una compensazione con nota credito come incasso in denaro',async()=>{await db.exec('update documenti_fiscali_elenco_operativo set importo_pagato=0,stornato=100');await expect(proof(await bank(20,100),100)).rejects.toThrow(/superano/);});
 it('annullare una prova libera soltanto la relativa quota',async()=>{await proof(await bank(20,40),40);await proof(await bank(21,60),60);await db.exec(`update bank_reconciliations set unmatched_at=now() where transaction_id='${id(20)}'`);await proof(await bank(22,40),40);expect((await q('select sum(matched_amount)::text n from bank_reconciliations where unmatched_at is null'))[0].n).toBe('100');});
 it('propone la fattura già pagata con il solo importo ancora documentabile',async()=>{await proof(await bank(20,40),40);const t=await bank(21,60);const rows=await call<{tipo:string;residuo:number}[]>('bank_candidati_movimento',[company,t,'F-200',false]);expect(rows.find(x=>x.tipo==='prova_fattura')?.residuo).toBe(60);});
 it('nega altra azienda, sola lettura e utente assente',async()=>{const t=await bank(20,100);await db.exec(`update documenti_fiscali_elenco_operativo set company_id='${other}'`);await expect(proof(t,100)).rejects.toThrow(/non trovata/);await db.exec("select set_config('test.readonly','true',false)");await expect(proof(t,100)).rejects.toThrow(/negato/);await expect(gen()).rejects.toThrow(/negato/);await db.exec("select set_config('test.user','',false)");await expect(proof(t,100)).rejects.toThrow(/negato/);});
 it('registra subito un acconto, resta in quadratura e il replay non duplica',async()=>{const r=await quota(20,40,'2026-02-01');await gen(r);expect(await liveQuotes()).toHaveLength(1);const before=await q('select * from contabilita_scritture order by id');await gen(r);expect(await q('select * from contabilita_scritture order by id')).toEqual(before);const [tot]=await balances();expect(tot.dare).toBe(tot.avere);expect((await q('select pagata_il from fatture_ricevute'))[0].pagata_il).toBeNull();});
 it('il saldo conserva due fatti con date distinte, senza pagamento cumulativo aggiuntivo',async()=>{await quota(20,40,'2026-02-01');await quota(21,60,'2026-03-01');await db.exec("update fatture_ricevute set pagata_il='2026-03-01'");await gen(bill);expect((await liveQuotes()).map(r=>r.data_registrazione)).toEqual(['2026-02-01','2026-03-01']);expect((await q("select count(*)::int n from contabilita_scritture where origine='pagamento'"))[0].n).toBe(0);});
 it('il recupero sostituisce per storno il vecchio saldo, anche in periodo stampato',async()=>{await call('contabilita_inserisci_scrittura',[company,'2026-03-01','Pagamento fornitore','Vecchio saldo',null,null,JSON.stringify([{conto_id:id(104),dare:100},{conto_id:id(105),avere:100}]),'pagamento',bill,null]);await quota(20,40,'2026-02-01');await quota(21,60,'2026-03-01');await db.exec("update fatture_ricevute set pagata_il='2026-03-01'");await q("insert into contabilita_esercizi(company_id,anno,stampato_fino_al) values($1,2026,'2026-03-31')",[company]);await gen(bill);expect(await liveQuotes()).toHaveLength(2);expect((await q("select data_registrazione::text d from contabilita_scritture where origine='pagamento'"))[0].d).toBe('2026-03-01');expect((await q("select data_registrazione::text d from contabilita_scritture where origine='storno'"))[0].d).toBe('2026-04-01');expect((await q("select count(*)::int n from contabilita_scritture where origine='storno'"))[0].n).toBe(1);const before=await q('select count(*)::int n from contabilita_scritture');await gen(bill);expect(await q('select count(*)::int n from contabilita_scritture')).toEqual(before);const [t]=await balances();expect(t.dare).toBe(t.avere);});
 it('storna una quota annullata senza cancellare la storia',async()=>{const r=await quota(20,40,'2026-02-01');await gen(r);await db.exec(`update bank_reconciliations set unmatched_at=now() where id='${r}'`);await gen(r);expect(await liveQuotes()).toHaveLength(0);expect((await q("select count(*)::int n from contabilita_scritture where origine='storno'"))[0].n).toBe(1);});
 it('non migra automaticamente le vecchie riconciliazioni di altre aziende o senza opt-in',async()=>{await quota(20,40,'2026-02-01',false);await gen(bill);expect(await liveQuotes()).toHaveLength(0);expect((await q("select count(*)::int n from contabilita_scritture where company_id=$1",[other]))[0].n).toBe(0);});
 it('ripartisce le ritenute senza perdere centesimi su tre quote',async()=>{await db.exec('update fatture_ricevute set totale_documento=120,netto_a_pagare=100,ritenuta_importo=20');await quota(20,33.33,'2026-02-01');await quota(21,33.33,'2026-03-01');await quota(22,33.34,'2026-04-01');await gen(bill);expect(await liveQuotes()).toHaveLength(3);const [tot]=await q<{n:string}>("select sum(rr.avere)::text n from contabilita_righe rr join contabilita_scritture s on s.id=rr.scrittura_id where s.origine='pagamento_banca' and rr.conto_id=$1",[id(107)]);expect(Number(tot.n)).toBe(20);const [t]=await balances();expect(t.dare).toBe(t.avere);});
 it('riconcilia fuori ordine e conserva la vera data di saldo; annullare una quota riapre il debito',async()=>{
  const a=await bank(20,-60,'2026-03-01'),b=await bank(21,-40,'2026-02-01');
  for(const [tx,amount] of [[a,60],[b,40]] as const)await call('riconcilia_movimento_su_documenti',[tx,JSON.stringify([{tipo:'ricevuta',id:bill,importo:amount}]),'Quota test']);
  expect((await q("select pagata_il::text d from fatture_ricevute"))[0].d).toBe('2026-03-01');
  expect((await q("select count(*)::int n from bank_reconciliations where payment_source->>'contabilita_quote_versione'='1'"))[0].n).toBe(2);
  await gen(bill);expect(await liveQuotes()).toHaveLength(2);
  await q('select private.fornitore_scollega_quota_banca(br) from bank_reconciliations br where transaction_id=$1',[a]);
  expect((await q('select pagata_il from fatture_ricevute'))[0].pagata_il).toBeNull();
  await gen(bill);expect(await liveQuotes()).toHaveLength(1);
 });

 it('se il vecchio saldo non può essere stornato non aggiunge una seconda uscita',async()=>{
  await call('contabilita_inserisci_scrittura',[company,'2026-03-01','Pagamento fornitore','Saldo precedente',null,null,JSON.stringify([{conto_id:id(104),dare:100},{conto_id:id(105),avere:100}]),'pagamento',bill,null]);
  await quota(20,40,'2026-02-01');
  const original=(await q<{d:string}>("select pg_get_functiondef('public.contabilita_storna_viva(uuid,text,uuid,text)'::regprocedure) d"))[0].d;
  try{
   await db.exec(`create or replace function public.contabilita_storna_viva(p_company uuid,p_origine text,p_id uuid,p_motivo text) returns boolean language plpgsql as $$begin raise exception 'Periodo non rettificabile';end$$;`);
   const result=await call<{errori:string[]}>('contabilita_genera_da_documenti',[company,2026,bill]);
   expect(result.errori.join(' ')).toContain('Periodo non rettificabile');expect(await liveQuotes()).toHaveLength(0);
  }finally{await db.exec(original);}
 });
 it('il recupero di una azienda non aggiorna le quote già esistenti di un altra',async()=>{
  const f=id(70),t=await bank(71,-500,'2026-02-01',other);
  await q("insert into fatture_ricevute(id,company_id,numero_fattura,totale_documento,netto_a_pagare,stato) values($1,$2,'ALTRA-1',500,500,'contabilizzata')",[f,other]);
  await q("insert into bank_reconciliations(id,company_id,transaction_id,fattura_ricevuta_id,matched_amount,payment_source) values($1,$2,$3,$4,500,'{\"tipo\":\"quota_fornitore\",\"contabilita_quote_versione\":1}')",[id(72),other,t,f]);
  const before=await q('select to_jsonb(br) j from bank_reconciliations br where company_id=$1',[other]);
  await quota(20,40,'2026-02-01');await gen(bill);
  expect(await q('select to_jsonb(br) j from bank_reconciliations br where company_id=$1',[other])).toEqual(before);
  expect((await q('select count(*)::int n from contabilita_scritture where company_id=$1',[other]))[0].n).toBe(0);
 });
 it('migrazione idempotente anche sui due corpi factory, senza cambiare dispatcher o ACL',async()=>{
  const native=await readFile(fixture+'commercial_raw_rpc_1129314.sql','utf8');
  await db.exec(native);
  await db.exec(native.replace('public.riconcilia_movimento_su_documenti(', 'private.commercial_raw_rpc_987654('));
  await db.exec(native.replace('public.riconcilia_movimento_su_documenti(', 'private.commercial_rls_rpc_987654(').replace('SECURITY DEFINER','SECURITY INVOKER'));
  await db.exec(`create or replace function public.riconcilia_movimento_su_documenti(p_transazione uuid,p_righe jsonb,p_nota text default null) returns jsonb language plpgsql security invoker as $w$begin if private.commercial_rpc_restricted(null::uuid,array[p_transazione]) then return private.commercial_rls_rpc_987654(p_transazione,p_righe,p_nota);else return private.commercial_raw_rpc_987654(p_transazione,p_righe,p_nota);end if;end$w$;`);
  await db.exec(`create table private.commercial_rpc_versions(signature text primary key,implementation text,original_definition text);`);
  await q('insert into private.commercial_rpc_versions values($1,$2,$3)',['riconcilia_movimento_su_documenti(uuid,jsonb,text)','conditional_invoker',native]);
  const before=await q("select prosrc,proacl::text,prosecdef from pg_proc where oid='public.riconcilia_movimento_su_documenti(uuid,jsonb,text)'::regprocedure");
  await db.exec(await readFile(migration,'utf8'));await db.exec(await readFile(migration,'utf8'));
  expect(await q("select prosrc,proacl::text,prosecdef from pg_proc where oid='public.riconcilia_movimento_su_documenti(uuid,jsonb,text)'::regprocedure")).toEqual(before);
  const bodies=await q<{h:string}>("select md5(prosrc) h from pg_proc where proname in('commercial_raw_rpc_987654','commercial_rls_rpc_987654')");
  expect((await q<{d:string}>('select original_definition d from private.commercial_rpc_versions'))[0].d).toContain('Le prove bancarie superano');
  expect(bodies).toHaveLength(2);expect(bodies[0].h).toBe(bodies[1].h);
  await db.exec('create or replace function private.commercial_raw_rpc_987654(p_transazione uuid,p_righe jsonb,p_nota text default null) returns jsonb language sql as $$select null::jsonb$$;');
  await expect(db.exec(await readFile(migration,'utf8'))).rejects.toThrow(/UNREVIEWED|IMPLEMENTATION/);
  await db.exec('rollback');
 });

});
