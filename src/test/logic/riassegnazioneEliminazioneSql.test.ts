// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const company = id(1), admin = id(10), user = id(11), nuovo = id(12);
const leggi = (f: string) => readFileSync(f, "utf8");
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(leggi("src/test/fixtures/commercial-resource-database.sql"));
  await db.exec(leggi("supabase/migrations/20290801123100_commercial_resource_access.sql"));
  await db.exec(leggi("src/test/fixtures/account-deletion-bootstrap.sql"));
  await db.exec(leggi("supabase/migrations/20290808120000_account_azienda_cancellazione_atomica.sql"));
  await db.exec(`create table if not exists orders(id uuid primary key default gen_random_uuid(),company_id uuid);
    alter table orders add column if not exists assigned_to uuid;
    create table if not exists tasks(id uuid primary key default gen_random_uuid(),company_id uuid,assigned_to uuid,status text);
    alter table tasks add column if not exists activity_scope text default 'generale', add column if not exists order_id uuid;
    create or replace function public.e_persona_ufficio(uuid,uuid) returns boolean language sql as 'select false';
    create schema if not exists private;
    create or replace function private.commessa_dell_azienda(uuid,uuid) returns boolean language sql as 'select true';
    alter table tasks add column if not exists title text default 'Attività', add column if not exists due_date date, add column if not exists created_by uuid;
    create table if not exists notifications(company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
    alter table notifications add column if not exists company_id uuid, add column if not exists user_id uuid, add column if not exists type text,
      add column if not exists title text, add column if not exists body text, add column if not exists entity_type text,
      add column if not exists entity_id uuid, add column if not exists action_url text;
    create table if not exists user_notification_preferences(user_id uuid,task_assigned_in_app boolean);
    -- Come in produzione per il ruolo di servizio, nelle aziende con regole sulle risorse commerciali.
    create or replace function public.create_notification(uuid,uuid,text,text,text,text,uuid,text) returns uuid language plpgsql
      as $f$ begin raise exception 'Authenticated resource-aware reader required'; end $f$;`);
  await db.exec(`begin;\n${leggi("supabase/migrations/20300204090000_riassegnazione_commesse_attivita.sql")}\ncommit;`);
  await db.exec(`create trigger avviso_attivita after update on tasks for each row execute function public.notify_task_assigned();`);
}, 30_000);
afterAll(async () => db?.close());

it("col destinatario passano commesse e attività aperte, non quelle completate", async () => {
  await db.exec(`insert into companies(id) values('${company}');
    insert into auth.users values('${admin}','a@example.test'),('${user}','u@example.test'),('${nuovo}','n@example.test');
    insert into profiles(id,company_id,email) values('${admin}','${company}','a@example.test'),('${user}','${company}','u@example.test'),('${nuovo}','${company}','n@example.test');
    insert into user_roles(user_id,role) values('${admin}','company_admin');
    insert into orders(company_id,assigned_to) values('${company}','${user}');
    insert into tasks(company_id,assigned_to,status) values('${company}','${user}','da_fare'),('${company}','${user}','completata');`);
  await db.query("select public.elimina_account_azienda($1,$2,$3,$4,false)", [company, user, admin, nuovo]);
  const righe = async (sql: string) => (await db.query<{ a: string | null }>(sql)).rows.map((r) => r.a);
  expect(await righe("select assigned_to a from orders where assigned_to is not null")).toEqual([nuovo]);
  expect(await righe("select assigned_to a from tasks where status='da_fare'")).toEqual([nuovo]);
  expect(await righe("select assigned_to a from tasks where status='completata'")).toEqual([user]);
  expect(await righe("select user_id a from notifications")).toEqual([nuovo]);
});
