import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { quoteDatabase, company, invoice, order, rateIds } from '@/test/helpers/quoteFatturaDatabase';

let db: Awaited<ReturnType<typeof quoteDatabase>>;
beforeEach(async () => {
  db = await quoteDatabase();
  await db.exec(`alter table public.documenti_fiscali add column documento_correlato_id uuid, add column sdi_stato text;
    create or replace function public.documento_stornato_totale(d uuid) returns numeric language sql stable set search_path=public as $$
      select coalesce(sum(abs(coalesce(nc.totale_da_pagare,nc.totale_documento,0))),0)
      from public.documenti_fiscali nc where nc.documento_correlato_id=d and nc.tipo='nota_credito'
        and nc.stato not in ('bozza','annullata','rifiutata') and upper(coalesce(nc.sdi_stato,''))<>'NS' and nc.deleted_at is null
    $$;`);
  // È la definizione effettiva più recente di rate_da_incassare.
  await db.exec(await readFile('supabase/migrations/20290614100000_unita_in_vendita_solo_rate_scritte.sql', 'utf8'));
}, 30000);
afterEach(async () => { await db?.close(); });
const residual = async () => Number((await db.query<{ totale: string }>(
  'select coalesce(sum(residuo),0) as totale from public.rate_da_incassare($1) where order_id=$2', [company, order],
)).rows[0].totale);
const fix = async () => db.exec(await readFile('supabase/migrations/20290801135000_rate_nota_credito_una_volta.sql', 'utf8'));
const nota = async (id: string, amount: number, stato='emessa') => db.query(
  `insert into public.documenti_fiscali(id,company_id,tipo,stato,documento_correlato_id,totale_documento,totale_da_pagare)
   values($1,$2,'nota_credito',$3,$4,$5,$5)`, [id, company, stato, invoice, amount],
);


it('rate ripartite: sottrae la nota di credito una sola volta e non duplica gli incassi', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await nota('50000000-0000-4000-a000-000000000001', 200);
  expect(await residual()).toBe(200); // Il difetto precedente sottrae 200 da ciascuna rata.
  await fix();
  await fix(); // Riapplicazione locale: la correzione non altera il calcolo.
  expect(await residual()).toBe(800);
  await db.query('insert into public.movimenti_cassa_native(company_id,documento_id,data_movimento,importo,tipo) values($1,$2,\'2026-11-17\',300,\'incasso\')', [company, invoice]);
  await db.query('update public.documenti_fiscali set importo_pagato=300 where id=$1', [invoice]);
  expect(await residual()).toBe(500);
  expect(Number((await db.query<{ totale: string }>('select sum(importo) totale from public.rate_incassi($1)', [company])).rows[0].totale)).toBe(300);
});

it('collegamento storico senza quote: la nota continua a ridurre il credito', async () => {
  await db.query('update public.order_installments set documento_fiscale_id=$1 where id=$2', [invoice, rateIds[0]]);
  await nota('50000000-0000-4000-a000-000000000001', 200);
  const before = await residual();
  await fix();
  expect(await residual()).toBe(before);
});

it('senza note di credito lascia invariato il piano di rate e i pagamenti', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.query('insert into public.movimenti_cassa_native(company_id,documento_id,data_movimento,importo,tipo) values($1,$2,\'2026-11-17\',400,\'incasso\')', [company, invoice]);
  await db.query('update public.documenti_fiscali set importo_pagato=400 where id=$1', [invoice]);
  const before = await residual();
  await fix();
  expect(before).toBe(600);
  expect(await residual()).toBe(before);
});

it('note annullate e rifiutate non riducono le rate; una nota totale le azzera', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await nota('50000000-0000-4000-a000-000000000001', 1000, 'annullata');
  await nota('50000000-0000-4000-a000-000000000002', 1000, 'rifiutata');
  await fix();
  expect(await residual()).toBe(1000);
  await nota('50000000-0000-4000-a000-000000000003', 1000);
  expect(await residual()).toBe(0);
});

it('quota storica inferiore alla rata: conserva spunta e data, senza inventare incassi', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1', [rateIds[0]]);
  await db.query('insert into public.movimenti_cassa_native(company_id,documento_id,data_movimento,importo,tipo) values($1,$2,\'2026-11-17\',100,\'incasso\')', [company, invoice]);
  await db.query('update public.documenti_fiscali set importo_pagato=100 where id=$1', [invoice]);
  expect((await db.query<{is_paid:boolean}>('select is_paid from public.order_installments where id=$1',[rateIds[0]])).rows[0].is_paid).toBe(true);
  const before = await residual();
  expect(before).toBe(700);
  await fix();
  expect(await residual()).toBe(before);
  const storico = (await db.query<{is_paid:boolean,paid_date:string|null}>('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0];
  await db.query('select private.sincronizza_quote_fattura($1)',[invoice]);
  expect((await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0]).toEqual(storico);
  expect(await residual()).toBe(before);
  await expect(db.query('update public.order_installments set documento_quota_lorda=200 where id=$1',[rateIds[0]])).rejects.toThrow('coprire interamente');
  expect((await db.query('select * from public.movimenti_cassa_native')).rows).toHaveLength(1);
});

it('quota storica superiore alla rata: la sincronizzazione non altera spunta e data', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.exec('alter table public.order_installments disable trigger user');
  await db.query("update public.order_installments set amount=200,is_paid=true,paid_date='2026-11-18' where id=$1",[rateIds[0]]);
  await db.exec('alter table public.order_installments enable trigger user');
  await fix();
  const storico = (await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0];
  await db.query('select private.sincronizza_quote_fattura($1)',[invoice]);
  expect((await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0]).toEqual(storico);
});

it('rata parziale con pagamento esterno effettivo: conserva incasso separato, spunta e data', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1', [rateIds[0]]);
  await db.query('insert into public.movimenti_cassa_native(company_id,documento_id,data_movimento,importo,tipo) values($1,$2,\'2026-11-17\',100,\'incasso\')', [company, invoice]);
  await db.query('update public.documenti_fiscali set importo_pagato=100 where id=$1', [invoice]);
  // Un pagamento indipendente, precedente al collegamento, può completare la rata.
  await db.query(`insert into public.prima_nota_entries(company_id,order_id,installment_id,entry_date,amount,direction)
    values($1,$2,$3,'2026-11-18',200,'entrata')`, [company,order,rateIds[0]]);
  const stato = (await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0];
  const pagamenti = (await db.query('select * from public.prima_nota_entries where installment_id=$1',[rateIds[0]])).rows;
  expect(stato).toMatchObject({ is_paid: true });
  expect((stato as {paid_date: unknown}).paid_date).not.toBeNull();
  expect(pagamenti).toHaveLength(1);
  const prima = await residual();
  await fix();
  await db.query('select private.sincronizza_quote_fattura($1)',[invoice]);
  expect((await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[0]])).rows[0]).toEqual(stato);
  expect((await db.query('select * from public.prima_nota_entries where installment_id=$1',[rateIds[0]])).rows).toEqual(pagamenti);
  // Il contratto numerico precedente non segnala l'ambiguità: la migrazione non lo spaccia per certo.
  expect(await residual()).toBe(prima);
});

it('nota con quota storica disallineata: conserva il calcolo legacy della rata incerta', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1', [rateIds[0]]);
  await nota('50000000-0000-4000-a000-000000000001', 20);
  const rata = async () => (await db.query('select residuo from public.rate_da_incassare($1) where order_id=$2 and installment_id=$3', [company,order,rateIds[0]])).rows;
  const prima=await rata();
  await fix();
  expect(await rata()).toEqual(prima);
});

it('piano disallineato e limite complessivo: non cambia nemmeno le altre rate del piano', async () => {
  await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])', [order, invoice, rateIds]);
  await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1', [rateIds[2]]);
  await db.query('update public.orders set total_amount=500 where id=$1', [order]);
  await nota('50000000-0000-4000-a000-000000000001', 200);
  const piano = async () => (await db.query('select installment_id,residuo from public.rate_da_incassare($1) where order_id=$2 order by installment_id',[company,order])).rows;
  const prima=await piano();
  await fix();
  expect(await piano()).toEqual(prima);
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
  const stato = (await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[2]])).rows[0];
  expect(Number((await db.query<{importo:string}>('select importo from public.rate_importi($1) where installment_id=$2',[company,rateIds[2]])).rows[0].importo)).toBe(400);
  await nota('50000000-0000-4000-a000-000000000001', 200);
  const piano = async () => (await db.query('select installment_id,residuo from public.rate_da_incassare($1) where order_id=$2 order by installment_id',[company,order])).rows;
  const prima=await piano();
  await fix();
  expect(await piano()).toEqual(prima);
  await db.query('select private.sincronizza_quote_fattura($1)',[invoice]);
  expect((await db.query('select is_paid,paid_date from public.order_installments where id=$1',[rateIds[2]])).rows[0]).toEqual(stato);
});

it('inserimento diretto di una rata completa: accetta la quota valida e rifiuta una quota parziale',async()=>{
  await fix();
  const doc='30000000-0000-4000-a000-000000000009', rata='40000000-0000-4000-a000-000000000009';
  await db.query('insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare) values($1,$2,$3,\'demo\',100,100)',[doc,company,order]);
  await db.query('insert into public.order_installments(id,order_id,position,amount,documento_fiscale_id,documento_quota_lorda,documento_quota_offset) values($1,$2,4,100,$3,100,0)',[rata,order,doc]);
  expect((await db.query('select id from public.order_installments where id=$1',[rata])).rows).toHaveLength(1);
  await db.query('delete from public.order_installments where id=$1',[rata]);
  await expect(db.query('insert into public.order_installments(id,order_id,position,amount,documento_fiscale_id,documento_quota_lorda,documento_quota_offset) values($1,$2,4,100,$3,50,0)',[rata,order,doc])).rejects.toThrow('coprire interamente');
});
