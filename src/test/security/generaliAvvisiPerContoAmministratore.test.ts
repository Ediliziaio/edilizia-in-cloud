/**
 * Avvisi delle commesse generali: in un'azienda con risorse riservate il calcolo era rifiutato a
 * ogni giro (28/12/2026), perché il servizio non diceva per conto di quale amministratore leggeva.
 */
// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const NOME = "20300131216000_generali_avvisi_per_conto_amministratore.sql";
const file = [`supabase/migrations/${NOME}`, `supabase/migrations-pending/${NOME}`].find((f) => existsSync(f))!;
const A = "11111111-1111-4111-8111-111111111111", C = "22222222-2222-4222-8222-222222222222", G = "33333333-3333-4333-8333-333333333333";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; grant usage on schema private, public to service_role;
    create table orders(id uuid, company_id uuid, assigned_to uuid, deleted_at timestamptz);
    create table commesse_generali(order_id uuid, company_id uuid);
    create table profiles(id uuid, company_id uuid, email text, first_name text, is_blocked boolean, deleted_at timestamptz);
    create table user_roles(user_id uuid, role text);
    create table multi_company_access(user_id uuid, company_id uuid, status text, expires_at timestamptz, access_role text);
    create table user_notification_preferences(user_id uuid, commesse_generali_in_app boolean, commesse_generali_email boolean);
    create table commesse_generali_documenti_voci(id uuid, company_id uuid, modello text, chiave text, nome text, ambito text, obbligatoria boolean, con_scadenza boolean, tolta boolean, posizione int);
    create table order_attachments(id uuid, order_id uuid, file_name text, file_url text, file_type text, created_at timestamptz);
    create table commesse_generali_documenti(id uuid, order_id uuid, voce text, tipo text, attachment_id uuid, scadenza date);
    create function has_permission_for_company(uuid, text, uuid) returns boolean language sql as 'select true';
    -- Stessa regola di private.commercial_verified_config_actor in produzione.
    create function private.attore() returns uuid language plpgsql stable as $$ begin
      if current_setting('role', true) <> 'service_role' then return null; end if;
      return (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-commercial-actor')::uuid; end $$;
    create function commessa_generale_riepilogo(p uuid) returns jsonb language plpgsql stable as $$ begin
      if private.attore() is distinct from '${A}'::uuid then raise exception 'Authenticated resource-aware reader required' using errcode = '42501'; end if;
      if p = '${C}' then raise exception 'rotta'; end if;
      return jsonb_build_object('figlie', '[]'::jsonb, 'sub', current_setting('request.jwt.claim.sub', true)); end $$;
    create function generale_contratto_leggi(p uuid) returns jsonb language sql stable as $$ select to_jsonb(private.attore()) $$;
    insert into orders values ('${G}', '${C}', '${A}', null), ('${C}', '${C}', '${A}', null);
    insert into commesse_generali values ('${G}', '${C}'), ('${C}', '${C}');
    insert into profiles values ('${A}', '${C}', 'a@example.test', 'Ada', false, null);
    insert into user_roles values ('${A}', 'company_admin');`);
  const sql = readFileSync(file, "utf8").replace(/^SET LOCAL.*$/gm, "");
  await db.exec(sql);
  await db.exec(sql); // rilanciabile
}, 60_000);
afterAll(() => db.close());

it("legge per conto dell'amministratore e poi rimette le intestazioni com'erano", async () => {
  const r = await db.transaction(async (t) => {
    await t.exec(`set local role service_role; select set_config('request.headers', '{"user-agent":"pg_net"}', true)`);
    const { rows } = await t.query<{ j: Record<string, never> }>(`select generali_avvisi_contesto('${G}') j`);
    const dopo = await t.query<{ h: string }>("select current_setting('request.headers', true) h");
    return { j: rows[0].j as { riepilogo: { sub: string }; contratto: string }, h: dopo.rows[0].h };
  });
  expect(r.j.riepilogo.sub).toBe(A);
  expect(r.j.contratto).toBe(A);
  expect(JSON.parse(r.h)).toEqual({ "user-agent": "pg_net" });
});

it("se il calcolo si rompe l'errore arriva; browser e anonimi restano fuori", async () => {
  await expect(db.transaction(async (t) => { await t.exec("set local role service_role"); await t.query(`select generali_avvisi_contesto('${C}')`); })).rejects.toThrow(/rotta/);
  for (const ruolo of ["anon", "authenticated"]) {
    await expect(db.transaction(async (t) => { await t.exec(`set local role ${ruolo}`); await t.query(`select generali_avvisi_contesto('${G}')`); })).rejects.toThrow(/permission denied/);
  }
});
