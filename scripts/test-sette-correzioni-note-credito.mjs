import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();let checks=0;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const company=id(1),customer=id(2),invoice=id(3),imported=id(4),otherCustomer=id(5),otherInvoice=id(6),actor=id(7);
try {
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('app.actor',true),'')::uuid$$;
 grant usage on schema auth to authenticated;
 create function user_can_access_company(c uuid)returns boolean language sql stable as $$select c=nullif(current_setting('app.company',true),'')::uuid and auth.uid() is not null$$;
 create table documenti_fiscali(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,stato text default 'bozza',data_emissione date,anagrafica_id uuid,documento_correlato_id uuid,cliente_snapshot jsonb default '{}',numero text,deleted_at timestamptz,sdi_stato text,sdi_id_trasmissione text);
 create table anagrafiche_native(id uuid primary key,company_id uuid,cliente_id uuid,partita_iva text,codice_fiscale text);
 create table invoices(id uuid primary key,company_id uuid,client_id uuid,client_company_name text,client_vat_number text,client_fiscal_code text,invoice_number text,issue_date date,document_type text,status text,deleted_at timestamptz);
 insert into anagrafiche_native values('${customer}','${company}','${id(20)}','01234567897',null),('${otherCustomer}','${company}','${id(21)}','11111111111',null);
 insert into documenti_fiscali(id,company_id,tipo,stato,data_emissione,anagrafica_id,numero)values('${invoice}','${company}','fattura','emessa','2026-10-10','${customer}','FT-2026-00123'),('${otherInvoice}','${company}','fattura','emessa','2026-10-10','${otherCustomer}','ALTRA');
 insert into invoices values('${imported}','${company}','${id(20)}','Rossi Materiali','01234567897',null,'EXT/00123','2026-10-01','invoice','paid',null);
 alter table documenti_fiscali enable row level security;alter table invoices enable row level security;alter table anagrafiche_native enable row level security;
 create policy fixture_access on documenti_fiscali to authenticated using(user_can_access_company(company_id))with check(user_can_access_company(company_id));
 create policy fixture_access on invoices to authenticated using(user_can_access_company(company_id));
 create policy fixture_access on anagrafiche_native to authenticated using(user_can_access_company(company_id));
 grant select,insert,update on documenti_fiscali to authenticated;grant select on invoices,anagrafiche_native to authenticated;
 `);
 await db.exec(await readFile(new URL('../supabase/migrations/20290810110300_nota_credito_fattura_riferimento.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20290810110300_nota_credito_fattura_riferimento.sql',import.meta.url),'utf8'));checks++; // Una ripetizione del rilascio deve essere idempotente.
 await db.exec(`set role authenticated;select set_config('app.actor','${actor}',false);select set_config('app.company','${company}',false);`);
 const create=async(ref={},related=null,client=customer,status='bozza')=>(await db.query(`insert into documenti_fiscali(company_id,tipo,stato,data_emissione,anagrafica_id,documento_correlato_id,fattura_riferimento) values($1,'nota_credito',$2,'2026-12-01',$3,$4,$5)returning id,fattura_riferimento`,[company,status,client,related,JSON.stringify(ref)])).rows[0];
 const native=await create({},invoice);assert.deepEqual(native.fattura_riferimento,{fonte:'native',id:invoice,numero:'FT-2026-00123',data:'2026-10-10'});checks++;
 const manual=await create({fonte:'manuale',numero:'EXT/00007',data:'2026-09-10'},null,customer,'emessa');assert.equal(manual.fattura_riferimento.numero,'EXT/00007');checks++;
 const ext=await create({fonte:'importate',id:imported});assert.equal(ext.fattura_riferimento.numero,'EXT/00123');checks++;
 const draft=await create();assert.ok(draft.id);checks++;
 await assert.rejects(db.query("update documenti_fiscali set stato='emessa'where id=$1",[draft.id]),/Inserisci numero e data/);checks++;
 await db.query("update documenti_fiscali set stato='annullata'where id=$1",[draft.id]);checks++;
 await assert.rejects(db.query("update documenti_fiscali set stato='emessa'where id=$1",[draft.id]),/Inserisci numero e data/);checks++;
 await assert.rejects(create({},otherInvoice),/stesso cliente/);checks++;
 await assert.rejects(create({fonte:'importate',id:imported},null,otherCustomer),/non appartiene/);checks++;
 await assert.rejects(create({fonte:'manuale',numero:'123',data:'2026-12-02'},null,customer,'emessa'),/non può precedere/);checks++;
 await assert.rejects(create({fonte:'manuale',numero:'123',data:'2026-02-30'}),/date\/time|out of range/);checks++;
 for(const term of ['123','ossi']) {
  const r=(await db.query('select cerca_fatture_nota_credito($1,$2,$3) result',[company,customer,term])).rows[0].result;
  if(term==='123')assert.equal(r.length,2);else assert.ok(r.every(x=>x.id!==otherInvoice));checks++;
 }
 await assert.rejects(db.query('select cerca_fatture_nota_credito($1,$2,$3)',[id(99),customer,'']),/Accesso non autorizzato/);checks++;
 await db.query("update documenti_fiscali set sdi_id_trasmissione='test'where id=$1",[manual.id]);
 await assert.rejects(db.query('update documenti_fiscali set fattura_riferimento=$1 where id=$2',[JSON.stringify({fonte:'manuale',numero:'MODIFICATA',data:'2026-09-10'}),manual.id]),/già trasmessa/);checks++;
 // Come documento_crea: jsonb_populate_record può passare NULL al posto del default.
 await db.query("insert into documenti_fiscali(company_id,tipo,fattura_riferimento)values($1,'fattura',null)",[company]);checks++;
 await db.query("update documenti_fiscali set stato='emessa'where id=$1",[native.id]);
 await db.query('update documenti_fiscali set deleted_at=now()where id=$1',[invoice]);
 await db.query("update documenti_fiscali set stato='pagata'where id=$1",[native.id]);
 assert.equal((await db.query('select fattura_riferimento from documenti_fiscali where id=$1',[native.id])).rows[0].fattura_riferimento.numero,'FT-2026-00123');checks++;
 const report={checks,passed:true,environment:'PostgreSQL PGlite isolato: trigger reale, RLS sintetica'};
 await mkdir(new URL('../output/sette-correzioni/',import.meta.url),{recursive:true});await writeFile(new URL('../output/sette-correzioni/note-credito-db-report.json',import.meta.url),JSON.stringify(report,null,2));console.log(report);
}finally{await db.close();}
