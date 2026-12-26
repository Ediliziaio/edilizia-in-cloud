// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { SEZIONI } from "@/lib/sezioni/catalogo";

const [A, B] = ["10000000-0000-4000-a000-000000000001", "10000000-0000-4000-a000-000000000002"];
const [CAPO, OPERAIO, PIATTAFORMA, ALTRO] = [1, 2, 3, 4].map((n) => `20000000-0000-4000-a000-00000000000${n}`);
const SQL = readFileSync("supabase/migrations/20300130140000_azienda_sezioni_spente.sql", "utf8");
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create type public.app_role as enum ('super_admin','company_admin');
    create table public.companies(id uuid primary key);
    create table public.profiles(id uuid primary key, company_id uuid, first_name text, last_name text, capo boolean, piattaforma boolean, bloccato boolean default false);
    create table public.company_flag_audit_log(id uuid primary key default gen_random_uuid(), company_id uuid not null, changed_by uuid not null, field_name text not null, old_value jsonb, new_value jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create function public.e_amministratore_di(p_azienda uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.profiles where id = auth.uid() and company_id = p_azienda and capo and not bloccato) $$;
    create function public.user_can_access_company(p_company_id uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.profiles where id = auth.uid() and company_id = p_company_id) $$;
    create function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer as $$ select exists(select 1 from public.profiles where id = _user_id and piattaforma) $$;
    create function public.admin_azienda_consentita(p_azienda uuid) returns boolean language sql stable security definer as $$ select public.has_role(auth.uid(), 'super_admin') $$;
    create function public.utente_bloccato() returns boolean language sql stable security definer as $$ select coalesce((select bloccato from public.profiles where id = auth.uid()), false) $$;
    grant usage on schema auth to authenticated, anon;
    insert into public.companies values ('${A}'), ('${B}');
    insert into public.profiles values ('${CAPO}','${A}','Mario','Rossi',true,false), ('${OPERAIO}','${A}','Luca','Bianchi',false,false), ('${PIATTAFORMA}',null,'Nome','Interno',false,true), ('${ALTRO}','${B}','Anna','Verdi',true,false);`);
  await db.exec(`begin; ${SQL}; commit;`);
  await db.exec(`begin; ${SQL}; commit;`); // si può rilanciare
}, 60_000);
beforeEach(() => db.exec("reset role; truncate public.azienda_sezioni_spente, public.company_flag_audit_log; update public.profiles set bloccato = false;"));
afterAll(() => db?.close());

const come = async (uid: string) => { await db.exec(`reset role; select set_config('app.uid','${uid}',false); set role authenticated;`); };
const imposta = (accesa: boolean, sezione = "render", azienda = A) => db.query("select public.azienda_sezione_imposta($1,$2,$3)", [azienda, sezione, accesa]);
const leggi = async () => (await db.query<{ sezione: string; spenta_da_nome: string }>("select sezione, spenta_da_nome from public.azienda_sezioni_spente order by 1")).rows;

it("l'amministratore spegne, tutta l'azienda lo vede, le altre no", async () => {
  await come(CAPO); await imposta(false);
  await come(OPERAIO); expect(await leggi()).toEqual([{ sezione: "render", spenta_da_nome: "Mario Rossi" }]);
  await come(ALTRO); expect(await leggi()).toEqual([]);
});

it("riaccende; ripetere lo stesso comando non riempie il registro", async () => {
  await come(CAPO); await imposta(false); await imposta(false); await imposta(true); await imposta(true);
  expect(await leggi()).toEqual([]);
  await db.exec("reset role");
  const r = await db.query<{ p: boolean; d: boolean }>("select (old_value->>'accesa')::boolean p, (new_value->>'accesa')::boolean d from public.company_flag_audit_log order by d");
  expect(r.rows).toEqual([{ p: true, d: false }, { p: false, d: true }]);
});

it("dipendente e amministratore di un'altra azienda non possono", async () => {
  for (const u of [OPERAIO, ALTRO]) { await come(u); await expect(imposta(false)).rejects.toThrow(/Solo un amministratore/); }
});

it("il superadmin può, e all'azienda non arriva il suo nome", async () => {
  await come(PIATTAFORMA); await imposta(false, "provvigioni");
  await come(CAPO); expect(await leggi()).toEqual([{ sezione: "provvigioni", spenta_da_nome: "Edilizia in Cloud" }]);
});

it("non si scrive direttamente, un bloccato non legge, chi non ha fatto l'accesso non chiama", async () => {
  await come(CAPO); await imposta(false);
  await expect(db.query("insert into public.azienda_sezioni_spente(company_id, sezione) values ($1,'sms')", [A])).rejects.toThrow(/permission denied/);
  await expect(db.query("delete from public.azienda_sezioni_spente")).rejects.toThrow(/permission denied/);
  await db.exec("reset role; update public.profiles set bloccato = true where first_name = 'Luca'");
  await come(OPERAIO); expect(await leggi()).toEqual([]);
  await db.exec("reset role; set role anon"); await expect(imposta(false)).rejects.toThrow(/permission denied/);
});

it("accetta tutti i nomi del catalogo e rifiuta quelli senza senso", async () => {
  await come(CAPO);
  for (const s of SEZIONI) await imposta(false, s.id);
  expect(await leggi()).toHaveLength(SEZIONI.length);
  await expect(imposta(false, "Non Valida!")).rejects.toThrow();
});
