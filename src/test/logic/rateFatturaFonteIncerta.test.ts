import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { quoteDatabase, company, invoice, order, rateIds } from '@/test/helpers/quoteFatturaDatabase';

let db: Awaited<ReturnType<typeof quoteDatabase>>;
const otherOrder = '20000000-0000-4000-a000-000000000002';
beforeEach(async () => {
  db = await quoteDatabase();
  await db.exec(`alter table public.documenti_fiscali add column updated_at timestamptz default now();
    alter table public.fattura_ordine add column id uuid default gen_random_uuid();
    create table public.lp_certificati_pagamento(id uuid primary key default gen_random_uuid(),company_id uuid,order_id uuid,documento_fiscale_id uuid);
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;`);
  await db.query('insert into public.orders(id,company_id,total_amount) values($1,$2,1000)', [otherOrder, company]);
  await db.query('update public.order_installments set documento_fiscale_id=$1 where id=$2', [invoice, rateIds[0]]);
  await db.exec(await readFile('supabase/migrations/20290803091000_fattura_quote_commessa_separate.sql', 'utf8'));
  await db.exec(await readFile('supabase/migrations/20290803091500_rate_piano_da_verificare.sql', 'utf8'));
  await db.exec(await readFile('supabase/migrations/20290803091600_rate_piani_azienda_da_verificare.sql', 'utf8'));
}, 30000);
afterEach(async () => { await db?.close(); });
const flags = async () => {
  const one = await db.query<{ value: boolean }>('select public.rate_piano_da_verificare($1,$2) value', [company, order]);
  const all = await db.query<{ da_verificare: boolean }>('select da_verificare from public.rate_piani_azienda_da_verificare($1) where order_id=$2', [company, order]);
  return [one.rows[0].value, all.rows[0].da_verificare];
};
it('rileva la fattura condivisa su rata storica senza quota e accetta solo attribuzione totale', async () => {
  expect(await flags()).toEqual([false, false]);
  await db.query('insert into public.fattura_ordine(company_id,fattura_id,ordine_id,importo_associato) values($1,$2,$3,null)', [company, invoice, otherOrder]);
  expect(await flags()).toEqual([true, true]);
  await db.query('insert into private.fattura_commessa_ripartizioni(company_id,fattura_id) values($1,$2)', [company, invoice]);
  await db.query('insert into private.fattura_commessa_quote(company_id,fattura_id,ordine_id,importo) values($1,$2,$3,1000)', [company, invoice, order]);
  expect(await flags()).toEqual([false, false]);
  await db.query('update private.fattura_commessa_quote set importo=500 where fattura_id=$1', [invoice]);
  expect(await flags()).toEqual([true, true]);
});
it('accetta bozza interamente attribuita e segnala documenti annullati, stornati o senza importo', async () => {
  await db.query("update public.documenti_fiscali set stato='bozza' where id=$1", [invoice]);
  expect(await flags()).toEqual([false, false]);
  // Riproduce un collegamento storico incoerente che i trigger moderni scollegano.
  await db.exec('alter table public.documenti_fiscali disable trigger user');
  for (const stato of ['annullata', 'stornata']) {
    await db.query('update public.documenti_fiscali set stato=$1 where id=$2', [stato, invoice]);
    expect(await flags()).toEqual([true, true]);
  }
  await db.query("update public.documenti_fiscali set stato='emessa', totale_documento=0 where id=$1", [invoice]);
  expect(await flags()).toEqual([true, true]);
});
it('segnala una rata storica e una con quota sulla stessa fattura, anche in bozza', async () => {
  await db.query("update public.documenti_fiscali set stato='bozza' where id=$1", [invoice]);
  expect(await flags()).toEqual([false, false]);
  await db.exec('alter table public.order_installments disable trigger user');
  await db.query(`insert into public.order_installments(id,order_id,position,label,amount,documento_fiscale_id,documento_quota_lorda,documento_quota_offset)
    values('40000000-0000-4000-a000-000000000099',$1,99,'Quota',100,$2,100,0)`, [order, invoice]);
  expect(await flags()).toEqual([true, true]);
});
