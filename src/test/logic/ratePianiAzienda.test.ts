import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { quoteDatabase, company, invoice, order, rateIds } from '@/test/helpers/quoteFatturaDatabase';
let db: Awaited<ReturnType<typeof quoteDatabase>>;
const o2='20000000-0000-4000-a000-000000000002', o3='20000000-0000-4000-a000-000000000003',other='10000000-0000-4000-a000-000000000002';
beforeEach(async()=>{
 db=await quoteDatabase();
 await db.exec(`create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.blocked',true),'')='yes'$$;
 create function public.utente_e_cliente_esterno() returns boolean language sql as $$select coalesce(current_setting('test.external',true),'')='yes'$$;
 create or replace function private.office_visible_order(o uuid) returns boolean language sql as $$select o::text<>coalesce(current_setting('test.hidden',true),'')$$;
 create or replace function private.office_order_rights(o uuid) returns jsonb language sql as $$select jsonb_build_object('amounts',o::text<>coalesce(current_setting('test.noamounts',true),''))$$;
 insert into orders(id,company_id,total_amount) values('${o2}','${company}',200),('${o3}','${company}',100);`);
 await db.exec(`alter table public.documenti_fiscali add column updated_at timestamptz default now();
  alter table public.fattura_ordine add column id uuid default gen_random_uuid();
  create table public.lp_certificati_pagamento(id uuid primary key default gen_random_uuid(),company_id uuid,order_id uuid,documento_fiscale_id uuid);`);
 await db.exec(await readFile('supabase/migrations/20290801130000_fattura_quote_commessa_separate.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801136000_rate_piano_da_verificare.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801137000_rate_piani_azienda_da_verificare.sql','utf8'));
},30000);
afterEach(async()=>{await db?.close()});
async function elenco(){return (await db.query<{order_id:string,da_verificare:boolean}>('select * from public.rate_piani_azienda_da_verificare($1) order by order_id',[company])).rows}

it('restituisce solo commesse visibili con diritto importi e lo stesso risultato della funzione singola',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.query('update order_installments set documento_quota_lorda=100 where id=$1',[rateIds[0]]);
 await db.exec(`select set_config('test.hidden','${o2}',false);select set_config('test.noamounts','${o3}',false);select set_config('test.billing','no',false)`);
 const rows=await elenco();expect(rows).toEqual([{order_id:order,da_verificare:true}]);
 const singolo=await db.query<{s:boolean}>('select public.rate_piano_da_verificare($1,$2) s',[company,order]);expect(rows[0].da_verificare).toBe(singolo.rows[0].s);
});
it('ammette fatturazione senza diritto importi, senza rivelare commesse non visibili o di altre aziende',async()=>{
 await db.exec(`insert into orders(id,company_id,total_amount) values('20000000-0000-4000-a000-000000000004','${other}',100);
 select set_config('test.noamounts','${o3}',false);select set_config('test.hidden','${o2}',false)`);
 expect(await elenco()).toEqual([{order_id:order,da_verificare:false},{order_id:o3,da_verificare:false}]);
 const singolo=await db.query<{s:boolean}>('select public.rate_piano_da_verificare($1,$2) s',[company,o3]);expect(singolo.rows[0].s).toBe(false);
 await db.exec("select set_config('test.billing','no',false)");
 expect(await elenco()).toEqual([{order_id:order,da_verificare:false}]);
 await expect(db.query('select public.rate_piano_da_verificare($1,$2)',[company,o3])).rejects.toThrow('Commessa non disponibile');
});
it('identifica il saldo ricalcolato e lascia inalterate le altre commesse',async()=>{
 await db.exec(`create or replace function public.rate_importi(c uuid)
 returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
 language sql stable set search_path=public as $$select i.id,i.order_id,i.type,case when i.type='balance' then greatest(0,o.total_amount-(select sum(j.amount) from order_installments j where j.order_id=i.order_id and j.id<>i.id)) else i.amount end,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id from order_installments i join orders o on o.id=i.order_id where o.company_id=c$$`);
 await db.query("update order_installments set type='balance' where id=$1",[rateIds[2]]);
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.query('update orders set total_amount=1100 where id=$1',[order]);
 expect(await elenco()).toEqual([{order_id:order,da_verificare:true},{order_id:o2,da_verificare:false},{order_id:o3,da_verificare:false}]);
});
it('segnala la rata non presente nei calcoli e non include altre aziende',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.exec(`insert into orders(id,company_id,total_amount) values('20000000-0000-4000-a000-000000000004','${other}',100);
 create or replace function public.rate_importi(c uuid)
 returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
 language sql stable set search_path=public as $$select i.id,i.order_id,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id from order_installments i join orders o on o.id=i.order_id where o.company_id=c and i.id<>'${rateIds[0]}'$$`);
 expect(await elenco()).toEqual([{order_id:order,da_verificare:true},{order_id:o2,da_verificare:false},{order_id:o3,da_verificare:false}]);
});
it('non abbina una rata con lo stesso id proveniente da un’altra commessa',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.exec(`create or replace function public.rate_importi(c uuid)
 returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
 language sql stable set search_path=public as $$select i.id,case when i.id='${rateIds[0]}' then '${o2}'::uuid else i.order_id end,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id from order_installments i join orders o on o.id=i.order_id where o.company_id=c$$`);
 expect((await elenco())[0]).toEqual({order_id:order,da_verificare:true});
});
it('esegue rate_importi una volta per azienda, anche con più commesse',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.exec(`create sequence public.rate_call_counter;
 create or replace function public.rate_importi(c uuid)
 returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
 language plpgsql volatile set search_path=public as $$begin perform nextval('public.rate_call_counter');return query select i.id,i.order_id,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id from order_installments i join orders o on o.id=i.order_id where o.company_id=c;end$$;`);
 await elenco();const r=await db.query<{n:string}>('select last_value::text n from public.rate_call_counter where is_called');expect(r.rows[0].n).toBe('1');
});
it('nega altre aziende, utenti bloccati, clienti esterni e chiamate anonime',async()=>{
 await expect(db.query('select * from public.rate_piani_azienda_da_verificare($1)',[other])).rejects.toThrow('Azienda non disponibile');
 await db.exec("select set_config('test.blocked','yes',false)");await expect(elenco()).rejects.toThrow('Azienda non disponibile');
 await db.exec("select set_config('test.blocked','no',false);select set_config('test.external','yes',false)");await expect(elenco()).rejects.toThrow('Azienda non disponibile');
 await db.exec("select set_config('test.external','no',false);set role anon");await expect(elenco()).rejects.toThrow(/permission denied/);
});
