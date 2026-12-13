// Real native accounting bodies, reconstructed from checked-in migrations.
// This isolates their decision branches; the full replay supplies the real RPC/RLS chain.
import{PGlite}from'@electric-sql/pglite';import{readFileSync}from'node:fs';import{beforeAll,afterAll,it,expect}from'vitest';
let db:PGlite;const C='10000000-0000-4000-a000-000000000001',I='20000000-0000-4000-a000-000000000001',T='30000000-0000-4000-a000-000000000001',R='40000000-0000-4000-a000-000000000001';
const native=readFileSync('supabase/migrations/20290421183000_prima_nota_fonti_allineate.sql','utf8');
function definition(name:string){const start=native.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');return native.slice(start,native.indexOf('END $function$;',start)+'END $function$;'.length);}
const observed=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/pn-misti-native-definitions.json','utf8'))as{proname:string;prosrc:string;source_md5:string}[];
const exact=(name:string)=>{const d=definition(name);const body=d.split('$function$')[1];return d.replace(body,()=>observed.find(x=>x.proname===name)!.prosrc);};
const bank=exact('prima_nota_allinea_banca'),payment=exact('prima_nota_allinea_incasso');
beforeAll(async()=>{db=new PGlite();await db.exec(`create schema auth;create schema private;create function auth.uid()returns uuid language sql as $$select null::uuid$$;
create table invoices(id uuid,company_id uuid,deleted_at timestamptz,document_type text,invoice_number text,client_company_name text);
create table invoice_payments(id uuid default gen_random_uuid(),company_id uuid,invoice_id uuid,amount numeric,payment_date date,payment_method text,reference text,created_by uuid);
create table documenti_fiscali(id uuid,company_id uuid);
create table prima_nota_entries(id uuid default gen_random_uuid(),company_id uuid,direction text,category text,description text,amount numeric,entry_date date,payment_method text,invoice_id uuid,invoice_payment_id uuid,account_label text,is_auto boolean,auto_source text,created_by uuid,reference_number text,reversal_of uuid,bank_transaction_id uuid,movimento_id uuid,documento_fiscale_id uuid,scadenza_id uuid,cost_id uuid,payment_payload jsonb,bank_account_id uuid,reconciliation_method text);
create table bank_transactions(id uuid,company_id uuid,reconciliation_status text,currency text,amount numeric,amount_eur numeric,booking_date date,value_date date,chiuso_senza_documento text,account_id uuid,description text);
create table bank_reconciliations(id uuid,company_id uuid,transaction_id uuid,invoice_id uuid,unmatched_at timestamptz,matched_amount numeric,prima_nota_id uuid,movimento_id uuid,documento_id uuid,scadenza_id uuid,fattura_ricevuta_id uuid,payment_source jsonb);
create table fatture_ricevute(id uuid,company_id uuid,company_cost_id uuid);
insert into invoices values('${I}','${C}',null,'invoice','Synthetic','Synthetic');`);await db.exec(bank);await db.exec(payment);},20000);afterAll(async()=>db?.close());
it('mixed300cash+200bank+500cash leaves PN300 even across three committed request transactions',async()=>{
 expect(bank+payment).not.toContain('current_setting');expect(bank+payment).not.toContain('set_config');
 const first=(await db.query<{id:string}>("insert into invoice_payments(company_id,invoice_id,amount,payment_date,payment_method)values($1,$2,300,'2026-01-03','cash')returning id",[C,I])).rows[0].id;
 await db.exec('begin');const a=(await db.query<{r:{esito:string}}>('select private.prima_nota_allinea_incasso($1,false)r',[first])).rows[0].r;await db.exec('commit');expect(a.esito).toBe('inseribile');
 await db.query("insert into bank_transactions(id,company_id,reconciliation_status,currency,amount,booking_date)values($1,$2,'reconciled','EUR',200,'2026-01-03')",[T,C]);await db.query('insert into bank_reconciliations(id,company_id,transaction_id,invoice_id,matched_amount)values($1,$2,$3,$4,200)',[R,C,T,I]);
 const second=(await db.query<{id:string}>("insert into invoice_payments(company_id,invoice_id,amount,payment_date,payment_method,reference)values($1,$2,200,'2026-01-03','bonifico',$3)returning id",[C,I,'recon:'+R])).rows[0].id;
 await db.exec('begin');const b=(await db.query<{r:{esito:string;motivo:string}}>('select private.prima_nota_allinea_incasso($1,false)r',[second])).rows[0].r;await db.exec('commit');expect(b).toMatchObject({esito:'da_verificare',origine:'banca'});expect(b.motivo).toContain('importi, date o collegamenti');
 const third=(await db.query<{id:string}>("insert into invoice_payments(company_id,invoice_id,amount,payment_date,payment_method)values($1,$2,500,'2026-01-03','cash')returning id",[C,I])).rows[0].id;
 await db.exec('begin');const c=(await db.query<{r:{esito:string;motivo:string}}>('select private.prima_nota_allinea_incasso($1,false)r',[third])).rows[0].r;await db.exec('commit');expect(c.esito).toBe('da_verificare');expect(c.motivo).toContain('riconciliazione bancaria');
 expect((await db.query('select count(*)::int n,sum(amount)::float8 paid from invoice_payments')).rows[0]).toEqual({n:3,paid:1000});expect((await db.query('select count(*)::int n,sum(amount)::float8 paid from prima_nota_entries')).rows[0]).toEqual({n:1,paid:300});
});
