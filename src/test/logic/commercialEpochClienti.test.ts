/**
 * Creare un cliente ricreava la pagina a tutta l'azienda e cancellava i moduli aperti (27/12/2026): la revisione degli
 * accessi saliva anche per chi non ha accessi. Deve restare ferma per il cliente, e salire per tutto il resto.
 */
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

let db: PGlite;
const C = "10000000-0000-4000-a000-000000000001", CLIENTE = "10000000-0000-4000-a000-000000000003", PORTALE = "10000000-0000-4000-a000-000000000004", COLLEGA = "10000000-0000-4000-a000-000000000005";

beforeAll(async () => {
  db = new PGlite();
  const originale = readFileSync("supabase/migrations/20290801123100_commercial_resource_access.sql", "utf8");
  await db.exec(`create schema private; create schema auth;
    create table auth.users(id uuid primary key);
    create table public.companies(id uuid primary key);
    create table public.profiles(id uuid primary key,company_id uuid,is_blocked boolean default false);
    create table public.user_roles(user_id uuid,role text);
    create table public.multi_company_access(user_id uuid,company_id uuid);
    create table public.staff_permissions(user_id uuid primary key,company_id uuid,allowed boolean default true);
    create table public.commercial_access_revisions(company_id uuid primary key,revision bigint not null default 0,updated_at timestamptz default now(),affected_user_id uuid,affected_revision bigint);`);
  await db.exec(originale.match(/CREATE FUNCTION private\.commercial_uuid\(p_value text\)[\s\S]*?END \$\$;/)![0]);
  await db.exec(`begin;${readFileSync("supabase/migrations/20300131081000_epoca_commerciale_non_per_i_clienti.sql", "utf8")}commit;`);
  for (const t of ["user_roles", "staff_permissions", "multi_company_access"])
    await db.exec(`create trigger epoca after insert or update or delete on public.${t} for each row execute function private.commercial_epoch_changed();`);
  await db.exec("create trigger epoca after update on public.profiles for each row execute function private.commercial_epoch_changed();");
}, 60000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec(`truncate public.user_roles,public.staff_permissions,public.multi_company_access,public.profiles,public.companies,auth.users;
    insert into public.companies values('${C}');
    insert into auth.users values('${PORTALE}'),('${COLLEGA}');
    insert into public.profiles values('${CLIENTE}','${C}'),('${PORTALE}','${C}'),('${COLLEGA}','${C}');
    insert into public.user_roles values('${COLLEGA}','company_staff'),('${PORTALE}','customer');
    delete from public.commercial_access_revisions; insert into public.commercial_access_revisions(company_id) values('${C}');`);
});
const revisione = async () => Number((await db.query<{ revision: number }>("select revision from public.commercial_access_revisions")).rows[0].revision);
const dopo = async (sql: string) => { await db.exec(sql); return revisione(); };

it("un cliente nuovo, anche bloccato perché senza portale o poi eliminato, non tocca i colleghi", async () => {
  expect(await dopo(`insert into public.user_roles values('${CLIENTE}','customer');update public.profiles set is_blocked=true where id='${CLIENTE}'`)).toBe(0);
  expect(await dopo(`delete from public.user_roles where user_id='${CLIENTE}'`)).toBe(0);
});
it("chi entra nel portale e viene bloccato o perde il ruolo ricalcola gli accessi", async () => {
  expect(await dopo(`update public.profiles set is_blocked=true where id='${PORTALE}'`)).toBe(1);
  expect(await dopo(`delete from public.user_roles where user_id='${PORTALE}'`)).toBe(2);
});
it("personale, ruoli, permessi e accessi ad altre aziende ricalcolano come prima", async () => {
  expect(await dopo(`insert into public.user_roles values('${PORTALE}','company_staff')`)).toBe(1);
  expect(await dopo(`delete from public.user_roles where user_id='${PORTALE}' and role='company_staff'`)).toBe(2);
  expect(await dopo(`update public.user_roles set role='company_admin' where user_id='${COLLEGA}'`)).toBe(3);
  expect(await dopo(`update public.profiles set is_blocked=true where id='${COLLEGA}'`)).toBe(4);
  expect(await dopo(`insert into public.staff_permissions values('${COLLEGA}','${C}')`)).toBe(5);
  expect(await dopo(`insert into public.multi_company_access values('${PORTALE}','${C}')`)).toBe(6);
  expect(await dopo(`update public.profiles set is_blocked=true where id='${PORTALE}'`)).toBe(7);
});
it("un collega che riceve anche il ruolo di cliente non passa per cliente e basta", async () => {
  expect(await dopo(`insert into public.user_roles values('${COLLEGA}','customer')`)).toBe(1);
});
