import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';

const cluster = startQaCluster('/tmp');
const db = cluster.connect();
const altro = cluster.connect();
let passed = 0;
try {
  await db.exec(`
    create schema private;
    create role anon; create role authenticated;
    create table public.unita_immobiliari(id int primary key, company_id int, order_id int,
      prezzo_listino numeric, prezzo_trattato numeric, prezzo_rogito numeric, stato_vendita text);
    create table public.unita_movimenti(unita_id int, company_id int, importo numeric, stornato_at timestamptz);
    create table public.ordini_variazione(order_id int, company_id int, impatto_economico numeric, status text);
    insert into public.unita_immobiliari values (1,1,1,300000,280000,null,'prenotata');
    insert into public.unita_movimenti values (1,1,25000,null),(1,1,10000,now()),(1,2,900000,null);
  `);
  const migration = readFileSync(new URL(process.env.EIC_QA_MIGRATION ?? '../supabase/migrations/20290901640000_unita_prezzo_copre_pagamenti.sql', import.meta.url), 'utf8');
  const correzione = readFileSync(new URL('../supabase/migrations/20291214020000_unita_prezzo_varianti_approvate.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // idempotenza
  await db.exec(correzione);
  await db.exec(correzione);
  const deny = async sql => {
    await assert.rejects(db.exec(sql), e => e.code === '22023'); passed++;
  };
  await deny('update public.unita_immobiliari set prezzo_trattato=24000 where id=1');
  await deny('update public.unita_immobiliari set prezzo_trattato=0 where id=1');
  await db.exec('update public.unita_immobiliari set prezzo_trattato=25000 where id=1'); passed++;
  await db.exec('update public.unita_immobiliari set prezzo_listino=100 where id=1'); passed++;
  await deny('update public.unita_immobiliari set prezzo_trattato=null where id=1');
  await deny("update public.unita_immobiliari set stato_vendita='libera' where id=1");
  await db.exec("insert into public.ordini_variazione values(1,1,5000,'approvato'),(1,1,10000,'bozza'),(1,2,900000,'approvato')");
  await db.exec('update public.unita_immobiliari set prezzo_trattato=20000 where id=1'); passed++;
  await deny('update public.unita_immobiliari set prezzo_trattato=19999.99 where id=1');
  await deny("update public.unita_immobiliari set prezzo_rogito=19000,stato_vendita='rogitata' where id=1");
  await db.exec('update public.unita_movimenti set stornato_at=now() where company_id=1');
  await db.exec('update public.unita_immobiliari set prezzo_trattato=100 where id=1'); passed++;

  // Un incasso concorrente blocca la stessa unità: il prezzo aspetta e legge il nuovo pagamento.
  const pid = (await altro.query('select pg_backend_pid() as pid')).rows[0].pid;
  await db.exec('update public.unita_immobiliari set prezzo_trattato=280000 where id=1');
  await db.exec('begin; select id from public.unita_immobiliari where id=1 for update; insert into public.unita_movimenti values(1,1,50000,null)');
  const update = altro.exec('update public.unita_immobiliari set prezzo_trattato=40000 where id=1').then(() => null, e => e);
  let bloccato = false;
  for (let tentativo = 0; tentativo < 100; tentativo++) {
    bloccato = (await db.query("select exists(select 1 from pg_stat_activity where pid=$1 and wait_event_type='Lock') as si", [pid])).rows[0].si;
    if (bloccato) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(bloccato, true);
  await db.exec('commit');
  assert.equal((await update)?.code, '22023'); passed++;
  assert.equal(Number((await db.query('select prezzo_trattato from public.unita_immobiliari where id=1')).rows[0].prezzo_trattato), 280000);
  console.log(JSON.stringify({ passed, engine: 'PostgreSQL locale', productionAccess: false }));
} finally {
  await db.close(); await altro.close(); cluster.stop();
}
