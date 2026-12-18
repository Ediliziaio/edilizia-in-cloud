/**
 * Proposta 20291221120000_agenzia_spesa_giorni (revisione del 18/12, D18): la spesa giorno per
 * giorno ha le stesse fonti della Panoramica, e chi non ha dato i permessi non la dà.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { come as comeDb, creaDb, id } from "./agenziaDbProva";

const IO = id(1), A = id(11), B = id(12), C = id(13);
let db: PGlite;
const come = <T = Record<string, unknown>>(sql: string, v: unknown[] = []) => comeDb<T>(db, IO, sql, v);
const giorni = (azienda: string) => come<{ giorno: string; meta: string; google: string; altro: string }>(
  "select giorno::text, meta, google, altro from agenzia_spesa_giorni($1::uuid, '2026-12-01'::date, '2026-12-05'::date)", [azienda]);

beforeAll(async () => {
  db = await creaDb(["20291221100000_agenzia_identita_e_deleghe.sql", "20291221110000_agenzia_numeri.sql", "20291221120000_agenzia_spesa_giorni.sql"]);
  await db.exec(`
  insert into companies values('${A}','Alfa Infissi',null,null,false),('${B}','Beta Bagni',null,null,false),('${C}','Gamma',null,null,false);
  insert into profiles(id,company_id,first_name,email) values('${IO}',null,'Io','io@studio.it');
  insert into multi_company_access(user_id,company_id,access_role,status) values('${IO}','${A}','company_staff','active'),('${IO}','${B}','company_staff','active');
  -- A ha dato i permessi marketing, B no; C non è un cliente.
  insert into permessi_test values('${IO}','${A}','can_view_marketing_reports');
  insert into mkt_spesa_giornaliera values('${A}','meta','2026-12-02',40),('${A}','meta','2026-12-04',60),('${A}','google','2026-12-04',999),
    ('${B}','meta','2026-12-02',10),('${C}','meta','2026-12-02',10);
  insert into google_ads_insights_cache(company_id,campaign_id,ad_group_id,ad_id,date_start,cost_micros) values
    ('${A}',null,null,null,'2026-12-03',25000000),('${A}',null,'${id(7)}',null,'2026-12-03',25000000);
  insert into campaign_costs values('${A}','2026-12-05',100),('${A}','2026-11-30',500);
  `);
}, 60_000);
afterAll(() => db?.close());

describe("D18: spesa giorno per giorno", () => {
  it("un giorno per riga, anche senza spesa; Meta una volta, Google per campagna, costi a mano nel loro giorno", async () => {
    const r = await giorni(A);
    expect(r.map((x) => x.giorno)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(r.map((x) => Number(x.meta))).toEqual([0, 40, 0, 60, 0]);
    expect(r.map((x) => Number(x.google))).toEqual([0, 0, 25, 0, 0]);
    expect(r.map((x) => Number(x.altro))).toEqual([0, 0, 0, 0, 100]);
  });
  it("senza permessi marketing, o fuori dai clienti, nessuna riga", async () => {
    expect(await giorni(B)).toEqual([]);
    expect(await giorni(C)).toEqual([]);
  });
  it("chiusa ad anon", async () => {
    const r = await db.query<{ ok: boolean }>("select has_function_privilege('anon', 'public.agenzia_spesa_giorni(uuid,date,date)', 'execute') as ok");
    expect(r.rows[0].ok).toBe(false);
  });
});
