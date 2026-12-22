import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
const uuid = n => "'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'"
const originale = 'supabase/migrations/20290423106000_compensazioni_anticipi_fornitori.sql'
const ddl = process.argv[2] ? readFileSync(process.argv[2],'utf8') :
  readFileSync(originale,'utf8').match(/CREATE OR REPLACE FUNCTION public\.registra_pagamento_costo\([\s\S]*?end \$function\$;/i)?.[0]
assert.ok(ddl, 'Definizione di pagamento mancante')
const storica = readFileSync('supabase/migrations/20261221145057_costi_banca_lettura_minima.sql','utf8')
const patch = readFileSync('supabase/migrations/20291225141000_costi_banca_lettura_minima.sql','utf8')
const pay = (n,amt='null',tx=n,req=n)=>"select public.registra_pagamento_costo("+uuid(n)+","+uuid(req)+","+amt+",current_date,'bonifico',null,"+uuid(tx)+",null)"
try{
await db.exec(`
create role operatore;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql as 'select null::uuid';
create table company_costs(id uuid,company_id uuid,is_paid boolean,name text,order_id uuid,supplier_id uuid,total numeric);
create table prima_nota_entries(id uuid default gen_random_uuid(),company_id uuid,direction text,category text,description text,amount numeric,entry_date date,payment_method text,reference_number text,cost_id uuid,order_id uuid,supplier_id uuid,is_auto boolean,auto_source text,created_by uuid,payment_request_id uuid,payment_payload jsonb,bank_transaction_id uuid,scadenza_id uuid,reversal_of uuid,bank_account_id uuid,account_label text);
create table scadenze(id uuid,company_id uuid,cost_id uuid,direction text,status text,paid_amount numeric);
create table bank_reconciliations(transaction_id uuid,unmatched_at timestamptz);
create table bank_transactions(id uuid,company_id uuid,transaction_type text,currency text,amount numeric,linked_invoice_id uuid,linked_installment_id uuid,linked_scadenza_id uuid,reconciliation_status text default 'pending',linked_cost_id uuid,reconciled_at timestamptz,metadata jsonb);
create function spesa_pagamento_autorizza(uuid) returns void language plpgsql as 'begin if $1 <> ${uuid(99).replaceAll("'","''")} then raise insufficient_privilege;end if;end';
create function spesa_pagamento_totale(uuid) returns numeric language sql as 'select total from public.company_costs where id=$1';
create function anticipi_compensati_costo(uuid,uuid,date) returns numeric language sql as 'select 0';
create function private.quote_rate_autonome(uuid,uuid) returns table(importo numeric) language sql as 'select 0::numeric';
create function spesa_pagamento_sincronizza(uuid) returns jsonb language sql as 'select jsonb_build_object(''residuo'',public.spesa_pagamento_totale($1)-sum(amount)) from public.prima_nota_entries where cost_id=$1';
grant usage on schema auth,private to operatore;
grant select,update on company_costs to operatore;
grant select,insert,update on prima_nota_entries to operatore;
grant select on scadenze,bank_reconciliations to operatore;
grant select(id,company_id,transaction_type,currency,amount,linked_invoice_id,linked_installment_id,linked_scadenza_id,reconciliation_status,linked_cost_id),update(linked_cost_id,reconciliation_status,reconciled_at) on bank_transactions to operatore;
${[1647,1195.6,780.8,225.7].map((amt,i)=>"insert into company_costs values("+uuid(i+1)+","+uuid(99)+",false,'SIM26',null,null,"+amt+"); insert into bank_transactions(id,company_id,transaction_type,currency,amount) values("+uuid(i+1)+","+uuid(i===3?98:99)+",'debit','EUR',-"+(i===2?400:amt)+");").join('\n')}
`)
// Ricostruzione da zero, prima della definizione della funzione di pagamento.
await db.exec(storica)
await db.exec(ddl)
await db.exec('set role operatore')
await assert.rejects(db.query(pay(1)),/permission denied for table bank_transactions/)
console.log("403 riprodotto")
await db.exec('reset role')
// Sui database esistenti entrambe le versioni devono produrre lo stesso risultato.
const definizione = async () => (await db.query("select pg_get_functiondef('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'::regprocedure) as ddl")).rows[0].ddl
const prima = await definizione()
await db.exec('begin')
await db.exec(storica)
const dopo = await definizione()
assert.notEqual(prima,dopo)
await db.exec(patch)
assert.equal(await definizione(),dopo)
await db.exec('rollback')
assert.equal(await definizione(),prima)
await db.exec(patch)
await db.exec(patch)
assert.equal(await definizione(),dopo)
await db.exec('set role operatore')
await assert.rejects(db.query('select metadata from bank_transactions'),/permission denied/)
await assert.rejects(db.query(pay(4)),/Movimento non compatibile/)
await assert.rejects(db.query(pay(3,399)),/Movimento non compatibile/)
for (const n of [1,1,2,3]){
 const {rows}=await db.query(pay(n,n===3?400:'null'))
 console.log(n,rows[0].registra_pagamento_costo.residuo)
}
const {rows}=await db.query("select count(*)::int n,sum(amount)::float8 pagato,(select count(*)::int from bank_transactions where reconciliation_status='reconciled') abbinati from prima_nota_entries")
assert.deepEqual(rows[0],{n:3,pagato:3242.6,abbinati:3})
console.log(rows)
} finally {await db.close()}
