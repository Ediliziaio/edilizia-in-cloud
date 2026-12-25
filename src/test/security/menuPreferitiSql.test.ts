// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";

const FILE = "20300129080000_menu_preferiti.sql";
const cartella = ["migrations", "migrations-pending"].find((c) => existsSync(`supabase/${c}/${FILE}`));
const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ANNA, BRUNO, MIA, ALTRUI] = [u(1), u(2), u(10), u(11)];
let db: PGlite;
const come = async (utente: string, q: string, ruolo = "authenticated", bloccato = "") => {
  await db.exec(`select set_config('test.uid', '${utente}', false), set_config('test.bloccato', '${bloccato}', false); set role ${ruolo}`);
  try { return (await db.query<{ voci: string[] }>(q)).rows; } finally { await db.exec("reset role"); }
};
const salva = (utente: string, azienda: string, voci: string, di = utente) => `insert into menu_preferiti(user_id, company_id, voci) values ('${di}', '${azienda}', ${voci})
  on conflict (user_id, company_id) do update set voci = excluded.voci returning voci`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key); create table companies(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create function user_can_access_company(p uuid) returns boolean language sql stable as $f$ select p = '${MIA}' $f$;
    create function utente_bloccato() returns boolean language sql stable as $f$ select coalesce(current_setting('test.bloccato', true), '') = 'si' $f$;
    insert into auth.users values ('${ANNA}'), ('${BRUNO}'); insert into companies values ('${MIA}'), ('${ALTRUI}');`);
  const sql = readFileSync(`supabase/${cartella}/${FILE}`, "utf8");
  await db.exec(`begin; ${sql} commit;`);
  await db.exec(`begin; ${sql} commit;`); // si può rilanciare
}, 60_000);
afterAll(() => db.close());

it("salva, aggiorna e rilegge i propri; quelli di un collega non si vedono e non si toccano", async () => {
  expect(await come(ANNA, salva(ANNA, MIA, "array['/azienda/ordini']"))).toEqual([{ voci: ["/azienda/ordini"] }]);
  expect(await come(ANNA, salva(ANNA, MIA, "array['/azienda/clienti']"))).toEqual([{ voci: ["/azienda/clienti"] }]);
  expect(await come(BRUNO, "select voci from menu_preferiti")).toEqual([]);
  expect(await come(BRUNO, "update menu_preferiti set voci = '{}' returning voci")).toEqual([]);
  await expect(come(BRUNO, salva(BRUNO, MIA, "'{}'", ANNA))).rejects.toThrow(/row-level security/);
  expect(await come(ANNA, "select voci from menu_preferiti")).toEqual([{ voci: ["/azienda/clienti"] }]);
});
it("rifiuta un'azienda non propria, un utente bloccato, chi non è entrato e un elenco enorme", async () => {
  await expect(come(ANNA, salva(ANNA, ALTRUI, "'{}'"))).rejects.toThrow(/row-level security/);
  expect(await come(ANNA, "select voci from menu_preferiti", "authenticated", "si")).toEqual([]);
  await expect(come("", "select voci from menu_preferiti", "anon")).rejects.toThrow(/permission denied/);
  await expect(come(ANNA, salva(ANNA, MIA, "array_fill('/azienda/x'::text, array[51])"))).rejects.toThrow(/menu_preferiti_misura/);
});
it("cancellando la persona spariscono anche i suoi preferiti", async () => {
  await db.exec(`delete from auth.users where id = '${ANNA}'`);
  expect((await db.query("select 1 from menu_preferiti")).rows).toEqual([]);
});
