import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { beforeAll, afterAll, it, expect } from 'vitest';
const db = new PGlite();
const company = '00000000-0000-4000-8000-000000000001';
const actor = '00000000-0000-4000-8000-000000000002';
const invoice = '00000000-0000-4000-8000-000000000003';
const tx = '00000000-0000-4000-8000-000000000004';
const migration = 'supabase/migrations/20290810110000_banca_etichette_fatture_importate.sql';
type Links = { financial: { label: string; url: string | null }[] };
async function links() { return (await db.query<{v: Links}>('select private.bank_movimento_links($1,$2) v',[company,tx])).rows[0].v; }
beforeAll(async () => {
  await db.exec(await readFile('src/test/fixtures/bancaQuote/schema.sql','utf8'));
  await db.exec(await readFile('src/test/fixtures/bancaQuote/support.sql','utf8'));
  await db.exec(`
    create function puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select public.has_permission_for_company($1,'can_view_costs',$2)$$;
    create function private.bank_target(uuid,text,uuid) returns jsonb language sql as $$select null::jsonb$$;
    create table private.fattura_ledger_eventi(id uuid,company_id uuid,fattura_id uuid,sorgente text,tipo text,storna_evento_id uuid);
    create table private.fattura_ledger_quote(evento_id uuid,ordine_id uuid);
    create table private.fattura_commessa_ripartizioni(company_id uuid,fattura_id uuid);
    create table private.bank_adjustment_payments(prima_nota_id uuid,company_id uuid);
    create table public.fattura_ordine(fattura_id uuid,company_id uuid,ordine_id uuid);
    create table bank_transaction_contexts(transaction_id uuid,company_id uuid,removed_at timestamptz,created_at timestamptz,id uuid,kind text,target_id uuid,amount numeric,note text);
    select set_config('test.company','${company}',false),set_config('test.user','${actor}',false);
    insert into bank_transactions(id,company_id,amount) values('${tx}','${company}',100);
    insert into invoices(id,company_id,invoice_number) values('${invoice}','${company}','FPR 14/26');
    insert into bank_reconciliations(company_id,transaction_id,invoice_id,matched_amount,payment_source) values('${company}','${tx}','${invoice}',100,'{"tipo":"prova","documento_id":"${invoice}"}');
  `);
  await db.exec(await readFile('src/test/fixtures/bancaQuote/bank_movimento_links.sql','utf8'));
},30000);
afterAll(()=>db.close());
it('riproduce il titolo mancante e risolve la fattura importata senza cambiare ACL o dati', async () => {
  expect((await links()).financial[0].label).toBe('Documento non disponibile');
  const before = (await db.query("select to_jsonb(p)-'prosrc' v from pg_proc p where oid='private.bank_movimento_links(uuid,uuid)'::regprocedure")).rows;
  const reconciliation = (await db.query('select to_jsonb(r) v from bank_reconciliations r')).rows;
  await db.exec(await readFile(migration,'utf8'));
  await db.exec(await readFile(migration,'utf8'));
  expect((await links()).financial[0]).toMatchObject({label:'Fattura FPR 14/26',url:'/azienda/documenti/importata/'+invoice});
  expect((await db.query("select to_jsonb(p)-'prosrc' v from pg_proc p where oid='private.bank_movimento_links(uuid,uuid)'::regprocedure")).rows).toEqual(before);
  expect((await db.query('select to_jsonb(r) v from bank_reconciliations r')).rows).toEqual(reconciliation);
});
it('mantiene riservati titolo e link quando il richiedente non può leggere la fattura', async () => {
  await db.exec("select set_config('test.company','00000000-0000-4000-8000-000000000099',false)");
  try { expect((await links()).financial[0]).toMatchObject({label:'Documento riservato',url:null}); }
  finally { await db.exec(`select set_config('test.company','${company}',false)`); }
});
it('non usa il titolo di una fattura appartenente a un altra azienda', async () => {
  await db.exec("update invoices set company_id='00000000-0000-4000-8000-000000000099'");
  try { expect((await links()).financial[0]).toMatchObject({label:'Pagamento',url:null}); }
  finally { await db.exec(`update invoices set company_id='${company}'`); }
});
