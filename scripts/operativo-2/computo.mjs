// Database effimero. Dipendenze minime e permessi simulati, RPC reale prima e dopo la migrazione.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const db = new PGlite();
const sql = name => readFile(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
const modifica = await sql("20291213211000_verifica_quantita_rendiconto.sql");
const precedente = await sql("20290704200000_avanzamento_del_giorno_anche_le_fasi.sql");
const id = n => "00000000-0000-4000-8000-00000000000" + n;
const salva = (q, verifica, doc = id(4)) => db.query(
  "select public.avanzamento_del_giorno_salva($1,'2026-12-13','rendiconto',$2,$3)",
  [id(1),doc,JSON.stringify([{sottofase_id:id(3),quantita:q,verifica}])]);
const totale = async () => (await db.query("select sum(quantita)::int as q from avanzamento_movimenti")).rows[0].q;
try {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${id(9)}'::uuid$$;
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function public.puo_modificare_commessa(uuid) returns boolean language sql as $$select true$$;
    create function public.sottofase_quantita_totale(uuid) returns numeric language sql as $$select 100$$;
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table order_work_phases(id uuid, order_id uuid);
    create table order_work_subphases(id uuid,phase_id uuid,a_movimenti boolean,modo_avanzamento text,quantita_contratto numeric,unita_contratto text);
    create table rendiconti_giornalieri(id uuid,order_id uuid,company_id uuid,data date,stato text);
    create table avanzamento_movimenti(order_id uuid,sottofase_id uuid,data date,quantita numeric,origine text,documento_id uuid);
    insert into orders values ('${id(1)}','${id(8)}',null);
    insert into order_work_phases values ('${id(2)}','${id(1)}');
    insert into order_work_subphases values ('${id(3)}','${id(2)}',true,'quantita',100,'m²');
    insert into rendiconti_giornalieri values ('${id(4)}','${id(1)}','${id(8)}','2026-12-13','bozza'),
      ('${id(7)}','${id(6)}','${id(8)}','2026-12-13','bozza');
    insert into public.avanzamento_movimenti values ('${id(1)}','${id(3)}','2026-12-13',12,'rapportino','${id(5)}');
    create function private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)
      returns void language sql as $$insert into public.avanzamento_movimenti values ('${id(1)}',$1,$3,$5,$7,$8)$$;
    ${precedente.slice(precedente.indexOf("create or replace function public.avanzamento_del_giorno_salva(")).split("$function$;")[0]}$function$;
  `);
  await salva(12);
  assert.equal(await totale(),24);
  await salva(0);
  await db.exec(modifica);
  await db.exec(modifica);
  await assert.rejects(salva(12), /altri documenti/);
  await assert.rejects(salva(12,{prima:0,altrove:0}), /cambiate/);
  assert.equal(await totale(),12);
  await salva(5,{prima:0,altrove:12});
  await assert.rejects(salva(5,{prima:0,altrove:12}), /cambiate/);
  assert.equal(await totale(),17);
  await salva(3,{prima:5,altrove:12});
  assert.equal(await totale(),15);
  await assert.rejects(salva(0,{prima:5,altrove:12}), /cambiate/);
  await assert.rejects(salva(0,undefined,id(7)), /bozza/);
  await salva(0,{prima:3,altrove:12});
  assert.equal(await totale(),12);
  await db.exec("update rendiconti_giornalieri set stato='confermato'");
  await assert.rejects(salva(1,{prima:0,altrove:12}), /bozza/);
  console.log("PASS duplicato riprodotto e bloccato, migrazione ripetuta, conferma, dati obsoleti, rettifica, storno, altra commessa e documento chiuso");
} finally { await db.close(); }
