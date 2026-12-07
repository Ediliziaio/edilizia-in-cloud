// Doppioni senza fornitore (bolle), senza P.IVA (fatture ricevute) e con gli zeri in testa: migrazioni
// 20290816100000, 20290816110000 e 20290816120000, lotto L0 di docs/piano-magazzino-bolla-fattura.md.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const AZ = "00000000-0000-4000-a000-000000000001";
const FORN = "00000000-0000-4000-a000-000000000002";
const leggi = (f: string) => readFileSync(`supabase/migrations/${f}`, "utf8");

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table ddt_ricezione(id uuid primary key default gen_random_uuid(), company_id uuid, supplier_id uuid,
      numero_ddt text, data_ricezione date, note text);
    create table fatture_ricevute(id uuid primary key default gen_random_uuid(), company_id uuid, fornitore_id uuid,
      cedente_piva text, cedente_ragione_sociale text, numero_fattura text, data_fattura date, stato text,
      created_at timestamptz default clock_timestamp());
    -- Come in produzione (20290104120000), ridotte all'essenziale.
    create function bolla_numero_norma(p_numero text) returns text language sql immutable as $f$
      select case when p_numero is null or btrim(p_numero) ~* '^s[ ./]*n([ ./]|$)' then ''
        else upper(regexp_replace(btrim(p_numero), '[^[:alnum:]]', '', 'g')) end $f$;
    create function bolla_fornitore_norma(p text) returns text language sql immutable as $f$
      select regexp_replace(regexp_replace(lower(coalesce(p, '')),
        '\\m(s\\.?r\\.?l\\.?s?|s\\.?p\\.?a\\.?|s\\.?n\\.?c\\.?|s\\.?a\\.?s\\.?)\\M', '', 'g'), '[^[:alnum:]]', '', 'g') $f$;
    create function bolla_lucchetto(c uuid, n text) returns void language sql as $f$
      select pg_advisory_xact_lock(hashtextextended('bolla:' || c::text || ':' || n, 0)) $f$;
  `);
  await db.exec(leggi("20290816100000_bolla_senza_fornitore_niente_doppioni.sql"));
  await db.exec(leggi("20290816110000_fattura_senza_piva_niente_doppioni.sql"));
  await db.exec(leggi("20290816120000_numero_bolla_senza_zeri_iniziali.sql"));
});
afterAll(async () => db?.close());

const bolla = (fornitore: string | null, numero: string, data: string) =>
  db.query(`insert into ddt_ricezione(company_id, supplier_id, numero_ddt, data_ricezione) values ($1,$2,$3,$4) returning id`,
    [AZ, fornitore, numero, data]);
const fattura = (ragione: string, numero: string, data: string, piva: string | null = null) =>
  db.query(`insert into fatture_ricevute(company_id, cedente_piva, cedente_ragione_sociale, numero_fattura, data_fattura, stato)
    values ($1,$2,$3,$4,$5,'non_letta') returning id`, [AZ, piva, ragione, numero, data]);

describe("bolla senza fornitore", () => {
  it("la seconda con lo stesso numero normalizzato e la stessa data è rifiutata", async () => {
    await bolla(null, "DDT-77", "2026-12-01");
    await expect(bolla(null, "ddt 77", "2026-12-01")).rejects.toThrow(/senza fornitore/);
  });
  it("altra data, o col fornitore, entra", async () => {
    await expect(bolla(null, "DDT-77", "2026-12-02")).resolves.toBeDefined();
    await expect(bolla(FORN, "DDT-77", "2026-12-01")).resolves.toBeDefined();
  });
  it("col fornitore vale ancora la regola dell'anno", async () => {
    await expect(bolla(FORN, "ddt 77", "2026-03-01")).rejects.toThrow(/fornitore e anno/);
  });
  it("gli zeri in testa non fanno un numero diverso", async () => {
    await bolla(FORN, "0010736", "2026-04-01");
    await expect(bolla(FORN, "10.736", "2026-04-02")).rejects.toThrow(/fornitore e anno/);
    const r = await db.query<{ a: string; b: string; c: string }>(
      `select bolla_numero_norma('000') a, bolla_numero_norma('S/N') b, bolla_numero_norma('DDT n. 012/A') c`);
    expect(r.rows[0]).toEqual({ a: "000", b: "", c: "12A" });
  });
  it("modificare le note di una bolla già caricata non è un doppione", async () => {
    await expect(db.query(`update ddt_ricezione set note = 'x' where supplier_id is null`)).resolves.toBeDefined();
  });
});

describe("fattura ricevuta senza P.IVA", () => {
  it("la stessa fattura caricata di nuovo è rifiutata, anche scritta diversa", async () => {
    await fattura("Fornitore Estero GmbH", "ZM/26/0043563", "2026-11-17");
    await expect(fattura("FORNITORE ESTERO GMBH.", "ZM 26 0043563", "2026-11-17")).rejects.toThrow(/già registrata/);
  });
  it("altro fornitore, altra data o con la P.IVA entrano", async () => {
    await expect(fattura("Altro Fornitore Srl", "ZM/26/0043563", "2026-11-17")).resolves.toBeDefined();
    await expect(fattura("Fornitore Estero GmbH", "ZM/26/0043563", "2026-11-18")).resolves.toBeDefined();
    await expect(fattura("Fornitore Estero GmbH", "ZM/26/0043563", "2026-11-17", "DE123456789")).resolves.toBeDefined();
  });
  it("una ragione sociale troppo corta non decide nulla", async () => {
    await fattura("AB", "1", "2026-11-17");
    await expect(fattura("AB", "1", "2026-11-17")).resolves.toBeDefined();
  });
  it("cambiare lo stato di una fattura già registrata non è un doppione", async () => {
    await expect(db.query(`update fatture_ricevute set stato = 'letta'`)).resolves.toBeDefined();
  });
  it("la ricerca usata dal lettore OCR trova quella già registrata", async () => {
    const r = await db.query<{ id: string }>(
      `select id from fattura_ricevuta_doppione_senza_piva($1, null, null, 'fornitore estero gmbh', 'zm-26-0043563', '2026-11-17')`, [AZ]);
    expect(r.rows).toHaveLength(1);
  });
});
