// Database effimero. Le funzioni di autorizzazione esterne sono sostituite da fixture.
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const id = n => "00000000-0000-0000-0000-"+String(n).padStart(12,"0");
const sql = readFileSync(new URL("../supabase/migrations/20291214050000_riparto_residui_piano.sql",import.meta.url),"utf8");
try {
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    grant usage on schema private to authenticated;
    create table public.orders(id uuid,company_id uuid,workflow_kind text,deleted_at timestamptz);
    create table public.generale_piano_versioni(id uuid,generale_id uuid,company_id uuid,stato text,updated_at timestamptz);
    insert into orders values ('${id(1)}','${id(2)}','generale',null),('${id(6)}','${id(7)}','generale',null);
    insert into generale_piano_versioni values
      ('${id(3)}','${id(1)}','${id(2)}','bozza',null),('${id(4)}','${id(1)}','${id(2)}','approvata',null),
      ('${id(5)}','${id(6)}','${id(7)}','bozza',null);
    create function auth.uid() returns uuid language sql as $$select '${id(8)}'::uuid$$;
    create function public.get_order_company_id(uuid) returns uuid language sql as $$select company_id from public.orders where id=$1$$;
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.puo_modificare_commessa(uuid) returns boolean language sql as $$select true$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='${id(2)}'::uuid$$;
    create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql as $$select false$$;
    create function private.commercial_rpc_assert_legacy(uuid,uuid[]) returns void language sql as $$select null::void$$;
    begin; ${sql} commit;
  `);
  const salva = (g=1,v=3,c={terreno:"mq"},prima={}) => db.query("select public.generale_riparto_residui($1,$2,$3,$4)",[id(g),id(v),JSON.stringify(prima),JSON.stringify(c)]);
  await db.exec("set role anon");
  await assert.rejects(salva(),{code:"42501"});
  await db.exec("set role authenticated");
  await assert.rejects(salva(6,5),{code:"42501"});
  await assert.rejects(salva(1,5),{code:"P0002"});
  await assert.rejects(salva(1,4),{code:"P0002"});
  for(const x of [{terreno:null},{terreno:"altro"},{vendite:"mq"},[]]) await assert.rejects(salva(1,3,x),{code:"22023"});
  await salva();
  await assert.rejects(salva(1,3,{terreno:"prezzo"}),{code:"P0002"});
  await db.exec("reset role");
  assert.deepEqual((await db.query("select criteri_residui from generale_piano_versioni order by id")).rows.map(x=>x.criteri_residui),[{terreno:"mq"},{},{}]);
  console.log("OK · scrittura, accesso anonimo, azienda, versione, validazione e conflitto");
} finally { await db.close(); }
