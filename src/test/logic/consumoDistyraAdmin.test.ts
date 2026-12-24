import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { SaltTestDatabase } from "../helpers/saltedgeDatabase";
import { QUOTA_MENSILE } from "../../../supabase/functions/_shared/distyraArricchimento";

const db = new SaltTestDatabase();
const a = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", b = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const uno = "11111111-1111-4111-8111-111111111111", due = "22222222-2222-4222-8222-222222222222", tre = "33333333-3333-4333-8333-333333333333";
const leggi = (nome: string) => readFile(`supabase/migrations/${nome}`, "utf8").catch(() => readFile(`supabase/migrations-pending/${nome}`, "utf8"));
type Banca = { id: string; azienda: string; usati: number; giri: number; falliti: number; scaricati: number | null; nuovi: number | null; ultimi: { stato: string }[] };
const consumo = async () => (await db.pg.query<{ d: { quota: number; usati: number; prima: number; azzera: string; banche: Banca[] } }>("select admin_consumo_distyra() d")).rows[0].d;

beforeAll(async () => {
  await db.setup();
  await db.pg.exec(`create type public.app_role as enum('super_admin','user');
    create function auth.uid() returns uuid language sql as $$select 'cccccccc-cccc-4ccc-cccc-cccccccccccc'::uuid$$;
    create function public.has_role(uuid, public.app_role) returns boolean language sql as $$select coalesce(current_setting('test.admin', true), 'false') = 'true'$$;
    create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.blocked', true), 'false') = 'true'$$;
    create table bank_sync_logs(id uuid primary key default gen_random_uuid(),company_id uuid,connection_id uuid,sync_type text,status text default 'running',accounts_synced integer default 0,transactions_fetched integer default 0,error_message text,started_at timestamptz default now(),completed_at timestamptz,triggered_by uuid);
    alter table companies add column if not exists name text;
    update companies set name = case id when '${a}' then 'Alfa' else 'Beta' end;`);
  await db.pg.exec(await leggi("20300126090000_distyra_arricchimento_una_volta.sql"));
  await db.pg.exec(await leggi("20300126190000_consumo_distyra_admin.sql"));
  await db.pg.exec(`grant usage on schema public, auth to authenticated, anon;
    delete from distyra_arricchimenti;
    insert into bank_connections(id, company_id, provider_slug, institution_id, institution_name, status) values
      ('${uno}','${a}','distyra','x','Banca Uno','linked'), ('${due}','${b}','distyra','x','Banca Due','disconnected'), ('${tre}','${b}','saltedge','x','Altra','linked');
    insert into distyra_arricchimenti(company_id, connection_id, stato, conteggiati, created_at) values
      (null, null, 'rettifica', 100, now()), ('${a}', '${uno}', 'riuscito', 7, now()), ('${a}', '${uno}', 'fallito', 2, now()),
      ('${b}', null, 'riuscito', 5, now()), ('${a}', '${uno}', 'riuscito', 50, now() - interval '40 days');
    insert into bank_sync_logs(company_id, connection_id, sync_type, status, started_at, movimenti_scaricati, movimenti_nuovi, movimenti_arricchiti) values
      ('${a}','${uno}','scheduled','success',now(),30,7,7), ('${a}','${uno}','manual','error',now(),null,null,null),
      ('${a}','${uno}','scheduled','success',now() - interval '40 days',900,900,900), ('${b}','${tre}','scheduled','success',now(),4,4,0);`);
}, 30000);
afterAll(() => db.pg.close());

it("somma il mese in corso, tiene la rettifica a parte e le parti fanno il totale", async () => {
  await db.pg.exec("set test.admin = 'true'; set role authenticated");
  const d = await consumo();
  await db.pg.exec("reset role");
  expect(d).toMatchObject({ quota: QUOTA_MENSILE, usati: 114, prima: 100 });
  expect(d.banche.map((x) => [x.azienda, x.usati])).toEqual([["Alfa", 9], ["Beta", 5]]);
  expect(d.prima + d.banche.reduce((t, x) => t + x.usati, 0)).toBe(d.usati);
  expect(d.banche[0]).toMatchObject({ id: uno, giri: 2, falliti: 1, scaricati: 30, nuovi: 7 });
  expect(d.banche[0].ultimi).toHaveLength(2);
  expect(new Date(d.azzera).getTime()).toBeGreaterThan(Date.now());
});

it("la legge solo un superadmin non bloccato", async () => {
  await db.pg.exec("set test.admin = 'false'; set role authenticated");
  await expect(consumo()).rejects.toThrow(/riservato al superadmin/);
  await db.pg.exec("set test.admin = 'true'; set test.blocked = 'true'");
  await expect(consumo()).rejects.toThrow(/riservato al superadmin/);
  await db.pg.exec("reset role; set role anon");
  await expect(consumo()).rejects.toThrow(/permission denied/);
  await db.pg.exec("reset role; set test.blocked = 'false'");
});
