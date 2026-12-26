// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("la policy degli ordini mostra solo assegnazioni personali e ordini creati dal titolare in assenza di accesso ufficio", async () => {
  const db = new PGlite();
  try {
    const sql = readFileSync("supabase/migrations/20290610101200_ordini_servizio_ditte.sql", "utf8");
    const end = sql.indexOf("-- Manda:");
    expect(end).toBeGreaterThan(0);
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      create table auth.users(id uuid primary key);
      create table public.companies(id uuid primary key);
      create table public.orders(id uuid primary key);
      create table public.subappaltatori(id uuid primary key, user_id uuid);
      grant usage on schema auth, private to authenticated;
      grant select on public.subappaltatori to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('fixture.uid')::uuid $$;
      create function public.get_my_company_id() returns uuid language sql stable as $$ select null::uuid $$;
      create function private.utente_solo_campo() returns boolean language sql as $$ select true $$;
      create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$ select false $$;
      ${sql.slice(0, end)}
      insert into auth.users select md5(n::text)::uuid from generate_series(1,3) n;
      insert into companies select id from auth.users;
      insert into subappaltatori select md5(n::text)::uuid, md5(case when n=3 then '2' else '1' end)::uuid from generate_series(1,3) n;
      insert into ordini_servizio_ditte(company_id,subappaltatore_id,tipo,titolo,created_by)
        select id,id,'ordine','Ordine '||n,md5('3')::uuid from
        (select n,md5(n::text)::uuid id from generate_series(1,3) n) f;
      set role authenticated;
    `);
    for (const [actor, expected] of [["1", ["Ordine 1","Ordine 2"]], ["2", ["Ordine 3"]], ["3", ["Ordine 1","Ordine 2","Ordine 3"]], ["4", []]] as const) {
      await db.query("select set_config('fixture.uid',md5($1::text),false)", [actor]);
      const rows = await db.query<{titolo:string}>("select titolo from ordini_servizio_ditte order by titolo");
      expect(rows.rows.map(r => r.titolo)).toEqual(expected);
    }
  } finally { await db.close(); }
}, 30000);
