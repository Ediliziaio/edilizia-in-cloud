import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = name => readFile(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
const originale = await sql("20281028022000_commessa_campo_sync_transazionale.sql");
const migrazione = await sql("20291213203100_rendiconto_segnale_commessa.sql");
const a = "00000000-0000-4000-8000-000000000001";
const b = "00000000-0000-4000-8000-000000000002";
const revisioni = async () => (await db.query("select revisione::int as n from commessa_campo_sync order by order_id")).rows.map(r => r.n);
try {
  // Dipendenze minime per le due migrazioni. Il canale di rete non è incluso.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create table companies(id uuid primary key);
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table order_work_phases(id uuid, order_id uuid);
    create table order_work_subphases(phase_id uuid);
    create table campo_rapportini(order_id uuid, source text, stato text);
    create table rendiconti_giornalieri(order_id uuid, stato text);
    insert into companies values ('${a}'), ('${b}');
    insert into orders values ('${a}','${a}',null), ('${b}','${b}',null);
    begin;
    ${originale.split("do $$ begin")[0]}
    ${migrazione}
    ${migrazione}
    commit;
  `);
  await db.exec(`insert into campo_rapportini values ('${a}','whatsapp','inviato');
    update campo_rapportini set stato='approvato';
    insert into rendiconti_giornalieri values ('${a}','bozza');
    update rendiconti_giornalieri set stato='confermato';`);
  assert.deepEqual(await revisioni(), [4]);
  await db.exec("begin; update rendiconti_giornalieri set stato='annullato'; rollback;");
  assert.deepEqual(await revisioni(), [4]);
  await db.exec(`update rendiconti_giornalieri set order_id='${b}';`);
  assert.deepEqual(await revisioni(), [5,1]);
  await db.exec("delete from rendiconti_giornalieri;");
  assert.deepEqual(await revisioni(), [5,2]);
  assert.equal((await db.query("select count(*)::int as n from commessa_campo_sync where company_id<>order_id")).rows[0].n,0);
  console.log("PASS migrazione ripetuta, segnale rapportino e rendiconto, rollback, cambio commessa, eliminazione e azienda");
  // L'ufficio regolarizza soltanto le annotazioni di rapportini approvati.
  const origine = await sql("20290116220000_rapportino_scarico_magazzino.sql");
  const funzione = origine.match(/create function public\.materiali_da_regolarizzare[\s\S]*?end; \$\$;/i)?.[0];
  assert.ok(funzione);
  await db.exec(`
    alter table campo_rapportini add column id uuid default gen_random_uuid(), add column materiali_usati jsonb,
      add column annullato_at timestamptz, add column data_lavoro date default current_date;
    create table rapportino_materiali_regolarizzati(rapportino_id uuid, chiave text);
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function public.puo_vedere_commessa(uuid) returns boolean language sql as $$select true$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
    ${funzione}
    update campo_rapportini set stato='inviato', materiali_usati='[{"descrizione":"Malta","quantita":3,"unita_misura":"sacchi"}]';
  `);
  const materiali = async () => (await db.query("select * from materiali_da_regolarizzare($1)", [a])).rows;
  assert.equal((await materiali()).length,0);
  await db.exec("update campo_rapportini set stato='approvato'");
  const righe = await materiali();
  assert.equal(righe.length,1);
  assert.deepEqual([righe[0].nome, Number(righe[0].quantita), righe[0].unita], ["Malta",3,"sacchi"]);
  await db.exec("update campo_rapportini set annullato_at=now()");
  assert.equal((await materiali()).length,0);
  await db.exec("update campo_rapportini set annullato_at=null");
  await db.query("insert into rapportino_materiali_regolarizzati values ($1,$2)",[righe[0].rapportino_id,righe[0].chiave]);
  assert.equal((await materiali()).length,0);
  console.log("PASS coda materiali WhatsApp prima e dopo approvazione, annullamento e regolarizzazione");
} finally {
  await db.close();
}
