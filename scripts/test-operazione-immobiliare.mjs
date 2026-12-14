// Collaudo ripetibile, solo su un PostgreSQL effimero senza rete. Nessuna credenziale reale.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as pausa } from "node:timers/promises";

const leggi = file => readFileSync(new URL("../supabase/migrations/" + file + ".sql", import.meta.url), "utf8");
const base = leggi("20281031120000_generale_unita_vendite");
const storico = leggi("20290313155500_commesse_storico_dipendenze");
const correzione = leggi("20291214020000_unita_prezzo_varianti_approvate");
function porzione(sql, da, a) {
  const inizio = sql.indexOf(da);
  const fine = sql.indexOf(a, inizio + da.length);
  assert(inizio >= 0 && fine > inizio, da);
  return sql.slice(inizio, fine);
}
const docker = (args, input) => execFileSync("docker", args, { input, encoding: "utf8", stdio: "pipe", timeout: 30000 }).trim();
const id = docker(["run", "--pull=never", "--rm", "-d", "--network", "none", "--user", "postgres",
  "--tmpfs", "/tmp:rw,mode=1777", "--entrypoint", "sh", "public.ecr.aws/supabase/postgres:17.6.1.084", "-c",
  'initdb -D /tmp/qadb --auth-local=trust --auth-host=reject --username=qa --no-locale --encoding=UTF8 >/tmp/init && exec postgres -D /tmp/qadb -k /tmp -h ""']);
const sql = input => docker(["exec", "-i", id, "psql", "-XAtq", "-h", "/tmp", "-U", "qa", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], input);
const nega = (input, codice) => assert.throws(() => sql(input), e => e.stderr.includes(codice));
const uuid = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
const azienda = uuid(1), altra = uuid(2), cliente = uuid(3), ordine = uuid(4), generale = uuid(5);
const stato = (nome, dati = {}) => "select generale_unita_stato('" + ordine + "','" + nome + "','" + JSON.stringify(dati) + "');";
try {
  for (let i = 0; i < 80; i++) {
    try { if (sql("select 1") === "1") break; } catch { await pausa(250); }
  }
  // Anagrafiche minime e autorizzazioni simulate. Le funzioni di vendita e i trigger sono quelli delle migrazioni.
  sql(`
    create schema private;
    create schema auth;
    create role anon;
    create role authenticated;
    create table companies(id uuid primary key);
    create table profiles(id uuid primary key, company_id uuid, deleted_at timestamptz, first_name text, last_name text, business_name text);
    create table orders(id uuid primary key, company_id uuid, commessa_generale_id uuid, order_code text, description text, total_amount numeric,
      deleted_at timestamptz, updated_at timestamptz, customer_id uuid, client_name text, vat_rate numeric default 10);
    create table commesse_generali(order_id uuid, modello text);
    create table ordini_variazione(order_id uuid, company_id uuid, impatto_economico numeric, status text check(status in ('bozza','approvato','rifiutato','annullato','in_attesa')));
    create table prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,direction text,category text,description text,
      amount numeric,entry_date date,payment_method text,order_id uuid,is_auto boolean,auto_source text,created_by uuid,unita_movimento_id uuid unique,
      payment_request_id uuid,payment_payload jsonb,reference_number text,reversal_of uuid);
    create function auth.uid() returns uuid language sql as $$select '${uuid(9)}'::uuid$$;
    create function get_order_company_id(uuid) returns uuid language sql as $$select company_id from public.orders where id=$1$$;
    create function user_can_access_company(uuid) returns boolean language sql as $$select $1='${azienda}'::uuid$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select public.user_can_access_company($3)$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function puo_incassare_fatture(uuid) returns boolean language sql as $$select public.user_can_access_company($1)$$;
    create function azienda_ancora_esiste(uuid) returns boolean language sql as $$select true$$;
    insert into companies values ('${azienda}'), ('${altra}');
    insert into profiles(id,company_id,first_name) values ('${cliente}','${azienda}','Cliente QA'), ('${uuid(8)}','${altra}','Altro QA');
    insert into commesse_generali values ('${generale}','sviluppo');
    insert into orders(id,company_id,commessa_generale_id,order_code,total_amount) values ('${ordine}','${azienda}','${generale}','A1',300000);
  `);
  for (const nome of ["unita_immobiliari", "unita_movimenti"])
    sql(porzione(base, "create table if not exists public." + nome + " (", ");") + ");");
  sql(`alter table unita_movimenti add column stornato_at timestamptz, add column stornato_da uuid, add column storno_prima_nota_id uuid,
    add column importo_cassa numeric, add column prima_nota_id uuid, add column richiesta_id uuid, add column richiesta_payload jsonb,
    add unique(company_id, richiesta_id);`);
  sql(porzione(base, "create or replace function public.generale_unita_numero", "create or replace function public.generale_unita_sigla_libera"));
  sql(porzione(base, "create or replace function public.generale_unita_allinea", "create or replace function public.generale_unita_nuova_commessa"));
  sql(porzione(storico, "create or replace function public.generale_unita_puo_incassare", "create or replace function public.generale_unita_movimento_aggiungi"));
  sql(porzione(storico, "CREATE OR REPLACE FUNCTION public.generale_unita_stato", "CREATE OR REPLACE FUNCTION public.generale_unita_dividi"));
  sql(leggi("20290901640000_unita_prezzo_copre_pagamenti"));
  nega(stato("prenotata", { acquirente_id: uuid(8) }), "P0002");
  const prenota = stato("prenotata", { acquirente_id: cliente, data: "2025-01-01", caparra: 20000, richiesta_id: uuid(11) });
  sql(prenota);
  sql(prenota);
  assert.equal(sql("select count(*) from unita_movimenti"), "1");
  nega(stato("libera"), "22023");
  sql(stato("compromesso", { prezzo: 280000, data: "2025-02-01", rogito_previsto: "2025-04-01" }));
  const acconto = `select generale_unita_incasso_registra('${ordine}','${uuid(12)}','acconto',50000,55000,'2025-03-01');`;
  assert.equal(sql(acconto), sql(acconto));
  sql(`insert into ordini_variazione values ('${ordine}','${azienda}',5000,'approvato'), ('${ordine}','${azienda}',2000,'bozza');`);
  const rogito = stato("rogitata", { prezzo: 280000, saldo: 215000, data: "2025-04-01", richiesta_id: uuid(13) });
  sql(rogito);
  sql(rogito);
  const cambia = prezzo => "update unita_immobiliari set prezzo_rogito=" + prezzo;
  nega(cambia(280001), "22023");
  sql(correzione);
  sql(correzione);
  sql(cambia(280001));
  sql(cambia(280000));
  nega(cambia(279999.99), "22023");
  nega(stato("libera"), "22023");
  assert.equal(sql("select stato_vendita from unita_immobiliari"), "rogitata");
  assert.equal(sql("select customer_id from orders"), cliente);
  assert.equal(sql("select count(*),sum(importo)::int,count(distinct prima_nota_id) from unita_movimenti"), "3|285000|3");
  assert.equal(sql("select count(*),sum(amount)::int from prima_nota_entries"), "3|313500");
  console.log("OK prenotazione, compromesso, rogito, retry, varianti, collegamenti in prima nota. Netto 285000, cassa 313500.");
} finally {
  docker(["stop", "-t", "3", id]);
}
