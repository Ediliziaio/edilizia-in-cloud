// @vitest-environment node
// Costo o debito si decide un mese alla volta: le regole della migrazione, eseguite in un database vuoto.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const migrazione = readFileSync("supabase/migrations/20300116152100_paghe_un_mese_alla_volta.sql", "utf8");
const funzione = (nome: string) => {
  const testo = migrazione.slice(migrazione.indexOf(`CREATE OR REPLACE FUNCTION private.${nome}(`)).match(/^CREATE[\s\S]*?AS \$\$[\s\S]*?\$\$;/)?.[0];
  if (!testo) throw new Error(`La migrazione non contiene più private.${nome}`);
  return testo;
};

const AZIENDA = "00000000-0000-0000-0000-000000000001";
let db: PGlite;
const valore = async (espressione: string, parametri: unknown[] = []) =>
  (await db.query<{ v: unknown }>(`select (${espressione})::text as v`, parametri)).rows[0].v;
const aDebito = async (mese: string) => (await valore("private.paghe_mese_a_debito($1, $2)", [AZIENDA, mese])) === "true";

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create schema private;
    create table private.paghe_fonti(azienda uuid, dal date, versione int, fonte text);
    create table private.paghe_revisioni(azienda uuid, periodo date, scrittura uuid);
    create table private.paghe_mesi_altrove(azienda uuid, periodo date, dove text);
    create table public.hr_cedolini(company_id uuid, anno int, mese int, stato text);
    create table public.contabilita_scritture(id uuid primary key default gen_random_uuid(), company_id uuid, origine text, origine_id uuid, storno_di uuid);
    ${["paghe_fonte_automatica", "paghe_mese_a_debito", "paghe_mese_nel_testo", "paghe_mese_del_tributo"].map(funzione).join("\n")}
    insert into private.paghe_fonti values ('${AZIENDA}', '2026-09-01', 1, 'cedolini');
    insert into public.hr_cedolini values ('${AZIENDA}', 2026, 8, 'pagato'), ('${AZIENDA}', 2026, 9, 'emesso'), ('${AZIENDA}', 2026, 10, 'bozza');`);
}, 60_000);
afterAll(() => db?.close());

describe("il mese scritto nella descrizione di un pagamento", () => {
  it.each([
    ["Stipendio · 11/2026", "2026-12-05", "2026-11-01"],
    ["STIPENDI SETTEMBRE 2026", "2026-10-10", "2026-09-01"],
    ["stip. sett. 2026", "2026-10-10", "2026-09-01"],
    ["Stipendi settembre", "2026-10-10", "2026-09-01"],
    // Senza anno, un mese che deve ancora venire è dell'anno prima.
    ["Stipendi dicembre", "2026-01-10", "2025-12-01"],
    ["Tredicesima", "2026-12-18", "2026-12-01"],
    // Una data è il giorno del bonifico, non il mese pagato.
    ["Bonifico del 10/11/2026", "2026-11-10", null],
    ["Bonifico stipendi del 10 settembre 2026", "2026-09-10", null],
    ["Bonifico stipendi", "2026-09-10", null],
  ])("%s, pagato il %s → %s", async (testo, data, atteso) => {
    expect(await valore("private.paghe_mese_nel_testo($1, $2)", [testo, data])).toBe(atteso);
  });
});

describe("il mese di un tributo dell'F24", () => {
  it.each([
    ["1001", 2026, 9, 2026, 8, "2026-08-01", "il mese della riga"],
    ["3802", 2026, 9, 2025, 9, "2026-09-01", "le addizionali portano l'anno d'imposta: vale il mese dell'F24"],
    ["1631", 2026, 9, 2026, 1, "2026-09-01", "i crediti non hanno mese: vale il mese dell'F24"],
    ["1001", null, null, null, null, "2026-09-01", "senza periodi: il mese prima del versamento"],
  ])("%s", async (codice, anno, mese, annoRiga, meseRiga, atteso) => {
    expect(await valore("private.paghe_mese_del_tributo($1, $2, $3, $4, $5, '2026-10-16')", [codice, anno, mese, annoRiga, meseRiga])).toBe(atteso);
  });
});

describe("un pagamento chiude un debito solo se il costo di quel mese è in una scrittura", () => {
  it("il primo mese di cedolini in contabilità non tocca i mesi prima, né quelli senza cedolini emessi", async () => {
    expect([await aDebito("2026-08-01"), await aDebito("2026-09-01"), await aDebito("2026-10-01")]).toEqual([false, true, false]);
  });

  it("«registrato altrove»: chiude debiti se il costo è in una scrittura, resta un costo se è nei pagamenti", async () => {
    await db.exec(`insert into private.paghe_mesi_altrove values ('${AZIENDA}', '2026-08-01', 'scrittura'), ('${AZIENDA}', '2026-09-01', 'pagamenti')`);
    expect([await aDebito("2026-08-01"), await aDebito("2026-09-01")]).toEqual([true, false]);
    expect(await valore("private.paghe_fonte_automatica($1, '2026-09-30')", [AZIENDA])).toBe("false");
    await db.exec("delete from private.paghe_mesi_altrove");
  });

  it("vale la scrittura dei cedolini già nel giornale, finché non è stornata", async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into public.contabilita_scritture(company_id, origine, origine_id) values ($1, 'cedolini', md5('cedolini:${AZIENDA}:2026:7')::uuid) returning id`, [AZIENDA]);
    expect(await aDebito("2026-07-01")).toBe(true);
    await db.query("insert into public.contabilita_scritture(company_id, origine, storno_di) values ($1, 'storno', $2)", [AZIENDA, rows[0].id]);
    expect(await aDebito("2026-07-01")).toBe(false);
  });
});
