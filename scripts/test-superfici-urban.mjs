import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const db = new PGlite();
const id = "00000000-0000-4000-8000-000000000001";
try {
  // Isola la nuova funzione. Il salvataggio preesistente è simulato.
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('app.utente',true),'')::uuid$$;
    create table public.unita_immobiliari(id uuid primary key,order_id uuid,mq_commerciali numeric);
    insert into unita_immobiliari values ('${id}','${id}',1);
    create table public.generale_fonti(id uuid primary key);
    create function public.generale_unita_salva(p_order_id uuid,p_dati jsonb) returns uuid language plpgsql as $$
    declare uid uuid;
    begin
      if auth.uid() is distinct from p_order_id then raise exception 'permessi'; end if;
      update unita_immobiliari set mq_commerciali=(p_dati->>'mq_commerciali')::numeric where order_id=p_order_id returning id into uid;
      return uid;
    end$$;`);
  await db.exec(readFileSync("supabase/migrations/20291215170000_superfici_e_coperture.sql","utf8"));
  const save = (peso=25,order=id) => db.query("select generale_unita_superfici($1,$2)",[order,JSON.stringify({
    mq_commerciali:999, superfici:{interni:{mq:100,peso:100},terrazzo:{mq:12.34,peso}}
  })]);
  await db.exec("set role anon");
  await assert.rejects(save(), /permission denied/);
  await db.exec("set role authenticated");
  await assert.rejects(save(), /Dati mancanti/);
  await db.exec(`set app.utente='${id}'`);
  await save();
  await assert.rejects(save(101),/coefficiente/);
  await assert.rejects(save(10,id.slice(0,-1)+"2"),/permessi/);
  await db.exec("reset role");
  assert.equal(Number((await db.query("select mq_commerciali from unita_immobiliari")).rows[0].mq_commerciali),103.09);
  await assert.rejects(db.exec(`insert into generale_fonti(id,assicurato,scadenza_polizza) values ('${id}',false,'2027-01-01')`),/polizza_coerente/);
  console.log("OK superfici e coperture");
} finally {
  await db.close();
}
