import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';

const embedded = process.env.EIC_QA_PGLITE === '1';
const pg = embedded ? new (await import('@electric-sql/pglite')).PGlite() : null;
const cluster = embedded ? { connect: () => pg, stop: () => {} } : startQaCluster();
const db = cluster.connect();
const legacy = JSON.parse(readFileSync('src/test/fixtures/contabilitaCategoriaLegacy.json', 'utf8'));
const snapshot = JSON.parse(readFileSync('src/test/fixtures/categoriaStoricaNative.json', 'utf8'));
const columns = JSON.parse(readFileSync('src/test/fixtures/contoGeneraleNative.json', 'utf8')).columns;
const migration = readFileSync('supabase/migrations/20290813010000_audit_conti_categorie_storiche.sql', 'utf8');
let passed = 0;
try {
  await db.exec(legacy.definizione);
  await db.exec('create schema private; create schema auth; create role anon; create role authenticated; create role service_role;');
  for(const table of [...new Set(columns.map(c=>c.table))])await db.exec(`create table public.${table}(${columns.filter(c=>c.table===table).map(c=>`\"${c.name}\" ${c.type}`).join(',')})`);
  await db.exec('alter table public.fatture_ricevute add column if not exists conto_generale_id uuid');
  for(const f of snapshot.functions)await db.exec(f.prefix+'AS $native$'+snapshot.bodies[f.corpo]+'$native$;');
  await db.exec("create function public.contabilita_genera_da_documenti(uuid,integer,uuid)returns jsonb language plpgsql as $$begin perform public.commercial_guard_rpc_1159044();return '{}'::jsonb;end$$");
  await db.exec(legacy.definizione.replace('public.contabilita_conto_da_categoria', 'private.categoria_precedente'));
  assert.equal((await db.query("select public.contabilita_conto_da_categoria('manutenzioni') valore")).rows[0].valore, '30.04'); passed++;
  await db.exec(migration);
  for (const [categoria, atteso] of [['manutenzioni','30.03'],['MANUTENZIONE','30.03'],['professionisti','30.03'],['professionista','30.03'],[' Telepass ','30.13'],['PEDAGGI','30.13'],['utenze','30.04'],['gas','30.04'],['subappalto','30.02']]) {
    assert.equal((await db.query('select private.contabilita_categoria_verificata($1,false) valore', [categoria])).rows[0].valore, atteso); passed++;
  }
  const invariati = ['materiali','mezzi','generali','finanza_enti','leasing','noli_servizi','attrezzature','consulenze_professionali','assicurazioni','carburanti','personale','Cassa Edile','IVA','software','marketing','energia','acqua','imposte','servizi',null,'','da confermare'];
  for (const categoria of invariati) {
    const r = (await db.query('select private.contabilita_categoria_verificata($1,false) nuovo,private.categoria_precedente($1) precedente', [categoria])).rows[0];
    assert.equal(r.nuovo, r.precedente); passed++;
  }
  await db.exec(migration); passed++;
  assert.equal((await db.query("select public.contabilita_conto_da_categoria('manutenzioni') valore")).rows[0].valore,'30.04');passed++;
  assert.equal((await db.query("select private.contabilita_categoria_verificata('manutenzioni',true) valore")).rows[0].valore,'30.04');passed++;
  assert.equal((await db.query("select private.contabilita_categoria_verificata('professionisti',true) valore")).rows[0].valore,'30.01');passed++;
  await db.exec('alter function private.contabilita_categoria_verificata(text,boolean) security definer');
  await assert.rejects(() => db.exec(migration), e => e.message.includes('existing helper')); passed++;
  await db.exec('rollback; alter function private.contabilita_categoria_verificata(text,boolean) security invoker;');
  await db.exec("create or replace function public.contabilita_conto_da_categoria(p_categoria text) returns text language sql set search_path=public as $$select 'diverso'::text$$;");
  await assert.rejects(() => db.exec(migration), e => e.message.includes('legacy mapper changed')); passed++;
  await db.exec('rollback;');
  console.log(JSON.stringify({ result: 'PASS', tests: passed, mode: embedded ? 'PGlite' : 'PostgreSQL17', productionWrites: false }));
} finally {
  if (pg) await pg.close(); else cluster.stop();
}
