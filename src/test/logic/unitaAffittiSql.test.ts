// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const FILE = "20291231240000_unita_in_affitto.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
const AZIENDA = u(9), ALTRA = u(10), UTENTE = u(7), GEN = u(50), A1 = u(51), DIVISA = u(52), ALTRUI = u(54), GEN2 = u(55);
let db: PGlite;
const come = async <T,>(q: string, ruolo = "authenticated") => {
  await db.exec(`set role ${ruolo}`);
  try { return (await db.query<T>(q)).rows; } finally { await db.exec("reset role"); }
};
const leggi = async (id = GEN) => (await come<{ d: { order_id: string; canone: number | null; inquilino: string | null; scadenza: string | null }[] }>(`select unita_affitti_leggi('${id}') d`))[0].d;
const salva = (id: string, resto: string) => come(`select unita_affitto_salva('${id}', ${resto})`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema private; create schema auth; grant usage on schema private, auth to authenticated, anon;
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create table companies(id uuid primary key); create table permessi(user_id uuid, permesso text, company_id uuid);
    create function has_permission_for_company(a uuid, b text, c uuid) returns boolean language sql stable security definer as $f$
      select exists(select 1 from permessi p where p.user_id=a and p.permesso=b and p.company_id=c) $f$;
    create function utente_bloccato() returns boolean language sql stable as $f$ select false $f$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $f$ select coalesce(current_setting('test.esterno', true), '') = 'si' $f$;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
    create table orders(id uuid primary key, company_id uuid not null, commessa_generale_id uuid, deleted_at timestamptz);
    create table unita_immobiliari(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid unique, divisa_il timestamptz);
    create function private.office_visible_order(p uuid) returns boolean language sql stable security definer as $f$
      select exists(select 1 from public.orders o join public.permessi p1 on p1.company_id = o.company_id and p1.user_id = auth.uid() where o.id = p) $f$;
    create function private.office_order_rights(p uuid) returns jsonb language sql stable security definer as $f$
      select jsonb_build_object('amounts', public.has_permission_for_company(auth.uid(), 'importi', o.company_id)) from public.orders o where o.id = p $f$;
    insert into companies values('${AZIENDA}'), ('${ALTRA}');
    insert into orders values('${GEN}','${AZIENDA}',null), ('${A1}','${AZIENDA}','${GEN}'), ('${DIVISA}','${AZIENDA}','${GEN}'), ('${GEN2}','${ALTRA}',null), ('${ALTRUI}','${ALTRA}','${GEN2}');
    insert into unita_immobiliari(company_id, order_id, divisa_il) values('${AZIENDA}','${A1}',null), ('${AZIENDA}','${DIVISA}',now()), ('${ALTRA}','${ALTRUI}',null);`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
}, 30000);
afterAll(() => db.close());
beforeEach(() => db.exec(`delete from unita_affitti; delete from permessi; select set_config('test.esterno','',false);
  insert into permessi select '${UTENTE}', p, '${AZIENDA}' from unnest(array['can_view_orders','can_edit_orders','importi']) p; select set_config('test.uid','${UTENTE}',false);`));

it("si mette in affitto, si cambia e si toglie", async () => {
  await salva(A1, "650.5, ' Rossi ', '2027-01-01', '2030-12-31'");
  expect((await come<{ n: number }>(`select jsonb_array_length(unita_affitti_leggi(null, '${AZIENDA}')) n`))[0].n).toBe(1);
  expect((await come<{ n: number }>(`select jsonb_array_length(unita_affitti_leggi(null, '${ALTRA}')) n`))[0].n).toBe(0);
  expect(await leggi()).toMatchObject([{ order_id: A1, canone: 650.5, inquilino: "Rossi", scadenza: "2030-12-31" }]);
  await salva(A1, "700");
  expect(await leggi()).toMatchObject([{ canone: 700, inquilino: null, scadenza: null }]);
  await salva(A1, "null");
  expect(await leggi()).toEqual([]);
});

it("canone e date sbagliati, unità divisa o di un'altra azienda: no", async () => {
  await expect(salva(A1, "0")).rejects.toThrow("canone al mese");
  await expect(salva(A1, "500, null, '2028-01-01', '2027-01-01'")).rejects.toThrow("prima dell'inizio");
  await expect(salva(DIVISA, "500")).rejects.toThrow("permesso");
  await salva(DIVISA, "null"); // togliere si può sempre
  await expect(salva(ALTRUI, "500")).rejects.toThrow("permesso");
  expect(await leggi(GEN2)).toEqual([]);
});

it("chi non vede gli importi vede l'affitto senza canone e non lo cambia; il cliente e chi non è entrato niente", async () => {
  await salva(A1, "500, 'Rossi'");
  await db.exec("delete from permessi where permesso='importi'");
  expect(await leggi()).toMatchObject([{ canone: null, inquilino: "Rossi" }]);
  await expect(salva(A1, "900")).rejects.toThrow("permesso");
  await db.exec("select set_config('test.esterno','si',false)");
  expect(await leggi()).toEqual([]);
  await expect(come("select * from unita_affitti")).rejects.toThrow("permission denied");
  await expect(come(`select unita_affitti_leggi('${GEN}')`, "anon")).rejects.toThrow("permission denied");
});
