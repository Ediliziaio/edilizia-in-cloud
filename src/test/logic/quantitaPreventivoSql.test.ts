import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, preventivo, voce] = [1, 2, 3].map(id);
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create table quotes(id uuid primary key, company_id uuid, status text, signed_at timestamp, deleted_at timestamp);
    create table quote_items(id serial primary key, company_id uuid, quote_id uuid, computo_voce_id uuid,
      quantity numeric(10,2), unit_price numeric, discount_percent numeric);
    create table computo_voci_estratte(id uuid primary key, company_id uuid, quantita numeric);
    grant select on all tables in schema public to authenticated;
    grant update on quotes, quote_items to authenticated;
    insert into quotes values ('${preventivo}', '${azienda}', 'bozza', null, null);
    insert into computo_voci_estratte values ('${voce}', '${azienda}', 1.005);
    insert into quote_items select n,'${azienda}', '${preventivo}', '${voce}', 1, 10, null from generate_series(1,2) n;
  `);
  await db.exec(readFileSync("supabase/migrations/20300202110000_quantita_preventivo_da_computo.sql", "utf8"));
  await db.exec("set role authenticated");
}, 30000);
afterAll(async () => db.close());
beforeEach(async () => {
  await db.exec("update quotes set status='bozza', signed_at=null, deleted_at=null; update quote_items set quantity=1");
});
const cambio: { voce: string; prima: number; dopo: number; prezzo: number; sconto: number | null } = { voce, prima: 1, dopo: 1.01, prezzo: 10, sconto: null };
const applica = (righe = [cambio, cambio], aziendaId = azienda) => db.query(
  "select aggiorna_quantita_da_computo($1,$2,$3) as n", [aziendaId, preventivo, JSON.stringify(righe)]);
const totale = async () => (await db.query("select sum(quantity)::text as q from quote_items")).rows[0];

it("aggiorna entrambe le righe collegate alla stessa voce", async () => {
  expect((await applica()).rows).toEqual([{n: 2}]);
  expect(await totale()).toEqual({q: "2.02"});
});
it("annulla tutto se manca una riga o se il prezzo è cambiato", async () => {
  await expect(applica([cambio])).rejects.toThrow(/cambiati/);
  await expect(applica([cambio, {...cambio, prezzo: 15}])).rejects.toThrow(/cambiati/);
  expect(await totale()).toEqual({q: "2.00"});
});
it("rifiuta un'altra azienda e i documenti inviati, firmati o eliminati", async () => {
  await expect(applica(undefined, id(4))).rejects.toThrow(/non modificabile/);
  for (const stato of ["status='inviato'", "status='bozza', signed_at=now()", "signed_at=null, deleted_at=now()"]) {
    await db.exec("update quotes set " + stato);
    await expect(applica()).rejects.toThrow(/non modificabile/);
  }
  expect(await totale()).toEqual({q: "2.00"});
});
