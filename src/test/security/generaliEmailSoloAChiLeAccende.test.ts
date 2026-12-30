/** Le email delle commesse generali nascono spente e le accende solo chi gestisce le persone di quell'azienda. */
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20300204110000_generali_email_solo_a_chi_le_accende.sql", "utf8").replace(/^set local.*$/gm, "");
const u = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const [ADMIN, GESTORE, OPERAIO, ALTRO, AZ, AZ2, GEN, AVV] = [1, 2, 3, 4, 5, 6, 7, 8].map(u);
let db: PGlite;
const come = <T,>(chi: string | null, q: string, ruolo = "authenticated") => db.transaction(async (t) => {
  await t.exec(`select set_config('test.uid', '${chi ?? ""}', true); set local role ${ruolo}`);
  return (await t.query<T>(q)).rows;
});
const persone = async (chi: string) => (await come<{ j: { user_id: string; attiva: boolean }[] }>(chi, `select generali_email_persone('${AZ}') j`))[0].j;
const daMandare = async () => (await come<{ j: { user_id: string }[] }>(null, "select generali_avvisi_email_da_mandare(50) j", "service_role"))[0].j.map((x) => x.user_id);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table orders(id uuid, company_id uuid, assigned_to uuid, order_code text, description text, deleted_at timestamptz);
    create table commesse_generali(order_id uuid, company_id uuid);
    create table profiles(id uuid, company_id uuid, email text, first_name text, last_name text, is_blocked boolean, deleted_at timestamptz);
    create table user_roles(user_id uuid, role text);
    create table multi_company_access(user_id uuid, company_id uuid, status text, expires_at timestamptz, access_role text);
    create table user_notification_preferences(user_id uuid unique, company_id uuid, commesse_generali_in_app boolean not null default true, commesse_generali_email boolean not null default true, updated_at timestamptz);
    create table commesse_generali_avvisi(id uuid, company_id uuid, generale_id uuid, tipo text, urgente boolean, titolo text, testo text, link text, creato_il timestamptz, risolto_il timestamptz);
    create table commesse_generali_avvisi_invii(avviso_id uuid, user_id uuid, company_id uuid, campanella_il timestamptz, email_dovuta boolean, email_il timestamptz);
    create function has_permission_for_company(p uuid, perm text, c uuid) returns boolean language sql stable set search_path = public as $$
      select case when perm = 'can_edit_settings_people' then exists (select 1 from user_roles r join profiles x on x.id = r.user_id where r.user_id = p and x.company_id = c)
                  else exists (select 1 from profiles x where x.id = p and x.company_id = c) end $$;
    insert into profiles values ('${ADMIN}','${AZ}','admin@x.test','Ada','Rossi',false,null), ('${GESTORE}','${AZ}','gest@x.test','Gino',null,false,null),
      ('${OPERAIO}','${AZ}','op@x.test','Olmo',null,false,null), ('${ALTRO}','${AZ2}','altro@x.test','Aldo',null,false,null);
    insert into user_roles values ('${ADMIN}','company_admin'), ('${ALTRO}','company_admin');
    insert into orders values ('${GEN}','${AZ}','${GESTORE}','G-1','Cantiere',null);
    insert into commesse_generali values ('${GEN}','${AZ}');
    insert into user_notification_preferences(user_id, company_id) values ('${ADMIN}','${AZ}');
    insert into commesse_generali_avvisi values ('${AVV}','${AZ}','${GEN}','fine_lavori',true,'t','x','/azienda/ordini/x',now(),null);
    insert into commesse_generali_avvisi_invii values ('${AVV}','${ADMIN}','${AZ}',now(),true,null), ('${AVV}','${GESTORE}','${AZ}',now(),true,null);`);
  await db.exec(sql);
}, 60_000);
afterAll(() => db.close());

it("dopo la migrazione nessuno le riceve, nemmeno chi non ha mai toccato le preferenze", async () => {
  expect(await daMandare()).toEqual([]);
  expect((await persone(ADMIN)).map((p) => [p.user_id, p.attiva])).toEqual([[ADMIN, false], [GESTORE, false]]);
});

it("accesa per una persona, parte solo a lei; e rilanciare la migrazione non cancella la scelta", async () => {
  await come(ADMIN, `select generali_email_imposta('${AZ}','${GESTORE}',true)`);
  expect(await daMandare()).toEqual([GESTORE]);
  await db.exec(sql);
  expect(await daMandare()).toEqual([GESTORE]);
  await come(ADMIN, `select generali_email_imposta('${AZ}','${GESTORE}',false)`);
  expect(await daMandare()).toEqual([]);
});

it("la campanella non cambia", async () => {
  const r = await db.query<{ v: boolean }>("select bool_and(commesse_generali_in_app) v from user_notification_preferences");
  expect(r.rows[0].v).toBe(true);
});

it("non può sceglierlo chi non gestisce le persone, un'altra azienda o un anonimo; né accendere un estraneo", async () => {
  for (const chi of [GESTORE, ALTRO]) {
    await expect(persone(chi)).rejects.toThrow(/Solo chi gestisce/);
    await expect(come(chi, `select generali_email_imposta('${AZ}','${GESTORE}',true)`)).rejects.toThrow(/Solo chi gestisce/);
  }
  for (const chi of [OPERAIO, ALTRO]) await expect(come(ADMIN, `select generali_email_imposta('${AZ}','${chi}',true)`)).rejects.toThrow(/non può ricevere/);
  await expect(come(null, `select generali_email_persone('${AZ}')`, "anon")).rejects.toThrow(/permission denied/);
  await expect(come(ADMIN, "select generali_avvisi_email_da_mandare(5)")).rejects.toThrow(/permission denied/);
});
