/** Cespiti e patrimonio netto: chi ha la sola visione legge ma non modifica (PGlite). */
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const come = async (chi: "admin" | "sola", sql: string) => {
  await db.exec(`set app.chi='${chi}'; set role authenticated`);
  try { return await db.query(sql); } finally { await db.exec("reset role"); }
};

describe("cespiti e patrimonio netto: chi li modifica", () => {
  beforeAll(async () => {
    await db.exec(`create role authenticated;
      create function contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$select current_setting('app.chi')='admin'$$;
      create table cespiti(id int primary key, company_id uuid default gen_random_uuid(), costo numeric);
      create table patrimonio_netto(id int primary key, company_id uuid default gen_random_uuid(), costo numeric);
      alter table cespiti enable row level security; alter table patrimonio_netto enable row level security;
      create policy tutti on cespiti using (true); create policy tutti on patrimonio_netto using (true);
      grant all on cespiti, patrimonio_netto to authenticated;
      insert into cespiti(id,costo) values(1,10); insert into patrimonio_netto(id,costo) values(1,10);`);
    const sql = await readFile("supabase/migrations/20291230130000_cespiti_patrimonio_solo_chi_amministra.sql", "utf8");
    await db.exec(`begin;${sql};commit;`);
    await db.exec(`begin;${sql};commit;`); // si può rilanciare
  }, 60000);
  afterAll(() => db.close());

  for (const tabella of ["cespiti", "patrimonio_netto"]) {
    it(`${tabella}: la sola visione legge ma non modifica`, async () => {
      expect((await come("sola", `select id from ${tabella}`)).rows).toHaveLength(1);
      await expect(come("sola", `insert into ${tabella}(id) values(2) returning id`)).rejects.toThrow(/row-level security/);
      expect((await come("sola", `update ${tabella} set costo=99 returning id`)).rows).toHaveLength(0);
    });
    it(`${tabella}: chi amministra modifica`, async () => {
      expect((await come("admin", `insert into ${tabella}(id) values(3) returning id`)).rows).toHaveLength(1);
      expect((await come("admin", `update ${tabella} set costo=99 where id=1 returning id`)).rows).toHaveLength(1);
    });
  }
});
