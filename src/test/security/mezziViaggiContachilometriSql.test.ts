import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const file = "20300131100000_mezzi_viaggi_contachilometri.sql";
const leggi = () => {
  for (const cartella of ["supabase/migrations-pending", "supabase/migrations"]) {
    try { return readFileSync(`${cartella}/${file}`, "utf8"); } catch { /* prima o dopo l'applicazione */ }
  }
  throw new Error("Migrazione non trovata");
};

describe("viaggio verificato e contachilometri del mezzo", () => {
  it("avanza solo coi viaggi verificati, senza tornare indietro", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated;
      create table mezzi(id int primary key, company_id int, contatore numeric, contatore_unita text, contatore_aggiornato_il date);
      create table mezzi_viaggi(id int primary key, company_id int, mezzo_id int, stato text, contatore_fine numeric, arrivo timestamptz);
      insert into mezzi values (1, 1, 80000, 'km', null);`);
    await db.exec(leggi());
    const contatore = async () => Number((await db.query<{ contatore: string }>("select contatore from mezzi")).rows[0].contatore);

    await db.exec("insert into mezzi_viaggi values (1,1,1,'inviato',80100,'2030-01-10 18:00+01')");
    expect(await contatore()).toBe(80000);
    await db.exec("update mezzi_viaggi set stato='verificato' where id=1");
    expect(await contatore()).toBe(80100);
    await db.exec("insert into mezzi_viaggi values (2,1,1,'verificato',80050,'2030-01-05 18:00+01'), (3,1,1,'verificato',null,'2030-01-11 18:00+01')");
    expect(await contatore()).toBe(80100);
    await db.close();
  });
});
