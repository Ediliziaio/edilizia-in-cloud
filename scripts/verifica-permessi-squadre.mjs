import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = name => readFileSync(new URL("../supabase/migrations/"+name+".sql",import.meta.url),"utf8");
const [azienda,ditta,scheda,utente,altro]=Array.from({length:5},()=>crypto.randomUUID());
try {
  await db.exec(`
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('test.lettura')='si'$$;
    create table public.orders(id uuid,order_code text,description text);
    create table public.subappaltatori(id uuid,company_id uuid,user_id uuid,is_active boolean);
    create table public.subappaltatori_sicurezza(id uuid,company_id uuid,campo_subappaltatore_id uuid,order_id uuid);
    create table public.subappaltatori_operai(id uuid default gen_random_uuid(),company_id uuid,subappaltatore_id uuid,nome text,cognome text,mansione text not null,telefono text,attivo boolean,updated_at timestamptz);
    insert into public.subappaltatori values('${ditta}','${azienda}','${utente}',true);
    insert into public.subappaltatori_sicurezza values('${scheda}','${azienda}','${ditta}',null);
    ${sql("20290610101500_campo_ditta_operai").split("create or replace function public.campo_ditte_operai_cantiere")[0]}
    ${sql("20291215194500_permessi_squadre_ditta")}
    set test.uid='${utente}';
    set test.lettura='no';
  `);
  const salva = mansione=>db.query("select public.campo_ditta_operaio_salva(null,$1,'Mario','Test',$2,null,true)",[scheda,mansione]);
  const conta = async()=> (await db.query("select jsonb_array_length(public.campo_ditta_schede()) schede,jsonb_array_length(public.campo_ditta_operai()) operai")).rows[0];
  await assert.rejects(salva(" "),{code:"22023"});
  await salva("Posatore");
  await db.exec("set test.lettura='si'");
  assert.deepEqual(await conta(),{schede:1,operai:1});
  await assert.rejects(salva("Tecnico"),{code:"42501"});
  await db.exec("set test.lettura='no';update public.subappaltatori set is_active=false");
  assert.deepEqual(await conta(),{schede:0,operai:0});
  await assert.rejects(salva("Tecnico"),{code:"42501"});
  await db.exec(`update public.subappaltatori set is_active=true;set test.uid='${altro}'`);
  assert.deepEqual(await conta(),{schede:0,operai:0});
  await assert.rejects(salva("Tecnico"),{code:"42501"});
  console.log("OK · mansione, sola lettura, disattivazione e altra ditta");
} finally { await db.close(); }
