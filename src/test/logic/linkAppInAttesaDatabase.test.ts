import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const A = "10000000-0000-4000-8000-000000000001", B = "10000000-0000-4000-8000-000000000002";
const chi = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create type app_role as enum ('super_admin','company_admin');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('prova.utente', true), '')::uuid$$;
    create table ruoli(utente uuid, azienda uuid, ruolo app_role);
    create function e_amministratore_di(p uuid) returns boolean language sql security definer as $$select exists(select 1 from public.ruoli where utente = auth.uid() and azienda = p and ruolo = 'company_admin')$$;
    create function has_role(u uuid, r app_role) returns boolean language sql security definer as $$select exists(select 1 from public.ruoli where utente = u and ruolo = r)$$;
    create table campo_link_accesso(id serial, company_id uuid, employee_id uuid, token_hash text, created_at timestamptz default now(), scade_il timestamptz, usato_il timestamptz, revocato_il timestamptz);
    revoke all on campo_link_accesso from public;
    insert into ruoli values ('${chi(1)}', '${A}', 'company_admin'), ('${chi(2)}', '${B}', 'company_admin'), ('${chi(3)}', null, 'super_admin');
    insert into campo_link_accesso(company_id, employee_id, token_hash, created_at, scade_il, usato_il, revocato_il) values
      ('${A}', '${chi(4)}', 'segreto', '2026-12-20T10:00:00Z', now() + interval '9 days', null, null),
      ('${A}', '${chi(5)}', 'segreto', '2026-12-01T10:00:00Z', now() - interval '1 day', null, null),
      ('${A}', '${chi(6)}', 'segreto', '2026-12-20T10:00:00Z', now() + interval '9 days', now(), null),
      ('${A}', '${chi(7)}', 'segreto', '2026-12-20T10:00:00Z', now() + interval '9 days', null, now()),
      ('${B}', '${chi(8)}', 'segreto', '2026-12-20T10:00:00Z', now() + interval '9 days', null, null);`);
  const sql = readFileSync("supabase/migrations/20300105090000_link_app_in_attesa.sql", "utf8");
  await db.exec(`begin;${sql};commit`);
  await db.exec(`begin;${sql};commit`); // si può rilanciare
}, 60_000);
afterAll(() => db.close());

const leggi = async (utente: string | null, azienda: string, ruolo = "authenticated") => {
  await db.exec(`select set_config('prova.utente', '${utente ?? ""}', false); set role ${ruolo}`);
  try { return (await db.query<Record<string, unknown>>("select * from public.link_app_in_attesa($1)", [azienda])).rows; } finally { await db.exec("reset role"); }
};

it("dice solo chi ha un link ancora buono e di quando, mai il link", async () => {
  const righe = await leggi(chi(1), A);
  expect(righe.map((r) => r.employee_id)).toEqual([chi(4)]);
  expect(Object.keys(righe[0]).sort()).toEqual(["creato_il", "employee_id"]);
});

it("solo a chi amministra quell'azienda, e al super amministratore", async () => {
  expect(await leggi(chi(2), A)).toEqual([]);
  expect(await leggi(null, A)).toEqual([]);
  expect((await leggi(chi(3), B)).map((r) => r.employee_id)).toEqual([chi(8)]);
  await expect(leggi(null, A, "anon")).rejects.toThrow(/permission denied/);
});
