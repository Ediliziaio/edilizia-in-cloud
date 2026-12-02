import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { quoteDatabase, company, invoice, order, rateIds } from '@/test/helpers/quoteFatturaDatabase';

let db: Awaited<ReturnType<typeof quoteDatabase>>;
beforeEach(async () => {
  db = await quoteDatabase();
  await db.exec(`create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.blocked',true),'')='yes'$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select coalesce(current_setting('test.external',true),'')='yes'$$;`);
 // Queste fixture isolano i permessi e il piano; la classificazione fattura reale
 // è verificata separatamente sullo schema completo.
 await db.exec(`create function private.fattura_quota_stato(c uuid,d uuid,o uuid)
 returns table(stato text,importo numeric) language sql stable as $$
 select 'intera'::text,null::numeric from public.documenti_fiscali f
 where f.company_id=c and f.id=d and f.ordine_id=o $$;`);
  await db.exec(await readFile('supabase/migrations/20290801136000_rate_piano_da_verificare.sql','utf8'));
},30000);
afterEach(async () => { await db?.close(); });
const check = async () => (await db.query<{incerto: boolean}>('select public.rate_piano_da_verificare($1,$2) incerto',[company,order])).rows[0].incerto;

it('segnala esclusivamente quote disallineate sul piano autorizzato',async()=>{
  expect(await check()).toBe(false);
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
  expect(await check()).toBe(false);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1',[rateIds[0]]);
  expect(await check()).toBe(true);
  await db.exec('alter table public.order_installments disable trigger user');
  await db.query('update public.order_installments set documento_quota_lorda=300, amount=200 where id=$1',[rateIds[0]]);
  await db.exec('alter table public.order_installments enable trigger user');
  expect(await check()).toBe(true);
});

it('non espone informazioni di aziende o commesse non accessibili',async()=>{
  await expect(db.query('select public.rate_piano_da_verificare($1,$2)',['10000000-0000-4000-a000-000000000002',order])).rejects.toThrow('Commessa non disponibile');
  await db.query('update public.orders set deleted_at=now() where id=$1',[order]);
  await expect(check()).rejects.toThrow('Commessa non disponibile');
});

it('blocca utenti disabilitati, clienti esterni e privi dei diritti importi e fatturazione',async()=>{
  await db.exec("select set_config('test.blocked','yes',false)");
  await expect(check()).rejects.toThrow('Commessa non disponibile');
  await db.exec("select set_config('test.blocked','no',false);select set_config('test.external','yes',false)");
  await expect(check()).rejects.toThrow('Commessa non disponibile');
  await db.exec("select set_config('test.external','no',false); create or replace function private.office_order_rights(o uuid) returns jsonb language sql as $$select '{\"amounts\":false}'::jsonb$$;");
  // Il solo segnale booleano segue la stessa matrice del permesso fatturazione.
  expect(await check()).toBe(false);
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1',[rateIds[0]]);
  expect(await check()).toBe(true);
  await db.exec("select set_config('test.billing','no',false)");
  await expect(check()).rejects.toThrow('Commessa non disponibile');
});

it('nega accesso anonimo anche tramite chiamata diretta',async()=>{
  await db.exec('set role anon');
  await expect(check()).rejects.toThrow(/permission denied/);
});


it('saldo ricalcolato: la quota salvata allineata non basta a dimostrare la coerenza del piano',async()=>{
  // Come rate_importi: l'ultima rata balance deriva dal totale meno le altre rate.
  await db.exec(`create or replace function public.rate_importi(c uuid)
    returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
    language sql stable set search_path=public as $$
      select i.id,i.order_id,i.type,case when i.type='balance' then greatest(0,o.total_amount-(select sum(j.amount) from order_installments j where j.order_id=i.order_id and j.id<>i.id)) else i.amount end,
        i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id
      from order_installments i join orders o on o.id=i.order_id where o.company_id=c
    $$;`);
  await db.query("update public.order_installments set type='balance' where id=$1",[rateIds[2]]);
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
  await db.exec('alter table public.order_installments disable trigger user');
  await db.query("update public.order_installments set is_paid=true,paid_date='2026-11-18' where id=$1",[rateIds[2]]);
  await db.exec('alter table public.order_installments enable trigger user');
  await db.query('update public.orders set total_amount=1100 where id=$1',[order]);
  expect(Number((await db.query<{importo:string}>('select importo from public.rate_importi($1) where installment_id=$2',[company,rateIds[2]])).rows[0].importo)).toBe(400);
  expect(await check()).toBe(true);
});

it('collisione UUID con una rata sintetica di altra commessa non contamina la verifica',async()=>{
  const altra='20000000-0000-4000-a000-000000000099';
  await db.query('insert into public.orders(id,company_id,total_amount,vat_rate) values($1,$2,1000,0)',[altra,company]);
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
  await db.exec(`create or replace function public.rate_importi(c uuid)
    returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
    language sql stable set search_path=public as $$
      select i.id,i.order_id,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id
      from order_installments i join orders o on o.id=i.order_id where o.company_id=c
      union all select '${rateIds[2]}'::uuid,'${altra}'::uuid,'balance'::text,999::numeric,false,null::date,null::date,null::uuid,null::uuid
    $$;`);
  expect(await check()).toBe(false);
});

it('se la rata non compare nel piano effettivo, non la considera verificata',async()=>{
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
  await db.exec(`create or replace function public.rate_importi(c uuid)
    returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
    language sql stable set search_path=public as $$
      select i.id,i.order_id,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id
      from order_installments i join orders o on o.id=i.order_id where o.company_id=c and i.id<>'${rateIds[2]}'::uuid
    $$;`);
  expect(await check()).toBe(true);
});

it('consente il segnale al ruolo autenticato autorizzato',async()=>{
  await db.exec('set role authenticated');
  expect(await check()).toBe(false);
});
