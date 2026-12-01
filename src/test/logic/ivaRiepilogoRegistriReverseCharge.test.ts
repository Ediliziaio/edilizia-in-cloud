/// <reference types="node" />
/**
 * P0-1 dell'audit del 30/11/2026 (`docs/audit-indipendente-sistema-iva-20261130.md`).
 *
 * P0-1 — Il registro e la liquidazione devono dire lo stesso numero.
 * `iva_riepilogo_registri` presumeva il 22% sul reverse charge, mentre
 * `liquidazione_iva_periodo` (lotto 25) l'aliquota la prende da
 * `iva_rc_aliquota`: documento, poi riga, poi codice IVA dell'anagrafica, e
 * dove resta ignota non integra. Sui due documenti di ottobre 2026 di Edilizia
 * Scavolo (34.000,00 € in reverse charge edile, codice `4RE`) il registro
 * stampava 7.480,00 € dove il foglio dello studio ha 1.360,00 €.
 *
 * La funzione SQL è quella vera, letta dalle migrazioni.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const company = uuid(1);
const utente = uuid(2);
let db: PGlite;

const MIGRAZIONI = [
  "20290720100000_iva_codici_anagrafica.sql",
  "20290720110000_iva_riepilogo_registri.sql",
  "20290725100000_iva_riepilogo_registri_aliquota_reverse_charge.sql",
];

interface Riga {
  codice: string;
  imponibile: number;
  imposta: number;
  imposta_detraibile: number;
  non_imponibile_esente: number;
}
interface Registro {
  chiave: string;
  righe: Riga[];
  totale: Omit<Riga, "codice">;
}
interface Riepilogo {
  calcolabile: boolean;
  motivo?: string;
  registri: Registro[];
  totali_lato: Record<string, Omit<Riga, "codice">>;
  avvisi?: string[];
  documenti?: Record<string, unknown>;
}

let n = 200;
const vendita = (data: string, righe: object[], extra: Record<string, unknown> = {}) =>
  db.query(
    `insert into documenti_fiscali (id, company_id, tipo, stato, numero, data_emissione, riepilogo_iva, imponibile_totale, iva_totale)
     values ($1, $2, 'fattura', 'emessa', $3, $4, $5::jsonb, $6, $7)`,
    [uuid(++n), company, `V${n}`, data, JSON.stringify(righe),
     extra.imponibile_totale ?? null, extra.iva_totale ?? null],
  );
const acquisto = (detrazione: string, righe: object[], extra: Record<string, unknown> = {}) =>
  db.query(
    `insert into fatture_ricevute (id, company_id, numero_fattura, data_fattura, data_detrazione, tipo_documento,
       cedente_piva, riepilogo_iva, integrazione, aliquota_reverse_charge, detraibilita_percentuale,
       imponibile_totale, iva_totale, totale_documento)
     values ($1, $2, $3, $4, $5, 'TD01', $6, $7::jsonb, false, $8, null, $9, $10, null)`,
    [uuid(++n), company, `A${n}`, detrazione, detrazione,
     `IT${String(n).padStart(11, "0")}`, JSON.stringify(righe),
     extra.aliquota_reverse_charge ?? null,
     extra.imponibile_totale ?? null, extra.iva_totale ?? null],
  );

/** Una riga in reverse charge edile: sulla fattura del fornitore l'imposta non c'è. */
const reverseCharge = (imponibile: number, extra: Record<string, unknown> = {}) => ({
  natura: "N6.7", aliquota: "0", imponibile: String(imponibile), imposta: "0", ...extra,
});

const riepilogo = async (anno: number, periodo: number): Promise<Riepilogo> =>
  (await db.query<{ r: Riepilogo }>("select iva_riepilogo_registri($1, $2, $3) as r", [company, anno, periodo]))
    .rows[0].r;

const registro = (r: Riepilogo, chiave: string): Registro => {
  const reg = r.registri.find((x) => x.chiave === chiave);
  if (!reg) throw new Error(`registro ${chiave} assente`);
  return reg;
};
const rigaDi = (reg: Registro, codice: string) => reg.righe.find((x) => x.codice === codice);

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(readFileSync("src/test/fixtures/iva_registri_base.sql", "utf8"));
  for (const f of MIGRAZIONI) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
    // Le migrazioni sono idempotenti: si applicano due volte, come in produzione.
    await db.exec(sql);
    await db.exec(sql);
  }
  await db.exec(`select set_config('test.user', '${utente}', false), set_config('test.company', '${company}', false);
    insert into companies values ('${company}');
    insert into fiscalita_impostazioni_iva values ('${company}', 2026, 'mensile');`);
  await db.query("select iva_codici_precarica($1)", [company]);

  // ---- Ottobre 2026: i due documenti veri, aliquota NON scritta sul documento,
  //      codice IVA `4RE` sulla riga (edilizia art. 17 c. 6: 4%).
  await acquisto("2026-10-08", [reverseCharge(14000, { codice_iva: "4RE" })]);
  await acquisto("2026-10-12", [reverseCharge(20000, { codice_iva: "4RE" })]);
  await vendita("2026-10-20", [{ aliquota: "22", imponibile: "1000", imposta: "220" }]);

  // ---- Novembre 2026: reverse charge con l'aliquota davvero ignota.
  //      Niente aliquota sul documento, niente sulla riga, nessun codice.
  await acquisto("2026-11-08", [reverseCharge(10000)]);

  // ---- Settembre 2026: l'aliquota è scritta sul documento. Il documento vince.
  await acquisto("2026-09-08", [reverseCharge(5000)], { aliquota_reverse_charge: 10 });

  await db.exec("set role authenticated");
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe("P0-1 — l'aliquota del reverse charge si prende, non si presume", () => {
  it("col codice IVA sulla riga il registro dà 1.360,00 €, non 7.480,00 €", async () => {
    const r = await riepilogo(2026, 10);
    const acq = rigaDi(registro(r, "acquisti_1"), "4RE");
    expect(acq, "la riga 4RE manca dal registro acquisti").toBeDefined();
    expect([Number(acq!.imponibile), Number(acq!.imposta)]).toEqual([34000, 1360]);
    // Nessuna riga 22RE inventata.
    expect(rigaDi(registro(r, "acquisti_1"), "22RE")).toBeUndefined();
  });

  it("il doppio passaggio porta lo stesso 1.360,00 € in Vendite 3", async () => {
    const r = await riepilogo(2026, 10);
    const vend = rigaDi(registro(r, "vendite_3"), "4RE");
    expect(vend).toBeDefined();
    expect([Number(vend!.imponibile), Number(vend!.imposta)]).toEqual([34000, 1360]);
    expect(Number(r.totali_lato.vendite.imposta)).toBe(220 + 1360);
  });

  it("l'aliquota scritta sul documento vince: 5.000 al 10% fa 500,00 €", async () => {
    const acq = rigaDi(registro(await riepilogo(2026, 9), "acquisti_1"), "10RE");
    expect(acq).toBeDefined();
    expect([Number(acq!.imponibile), Number(acq!.imposta)]).toEqual([5000, 500]);
  });

  it("dove l'aliquota è ignota non si integra, e il registro lo dice", async () => {
    const r = await riepilogo(2026, 11);
    // Niente 22RE: l'imposta non si inventa.
    expect(registro(r, "acquisti_1").righe.filter((x) => Number(x.imposta) !== 0)).toEqual([]);
    expect(Number(registro(r, "vendite_3").totale.imposta)).toBe(0);
    expect(r.documenti?.reverse_charge_aliquota_ignota).toBe(1);
    expect(Array.isArray(r.documenti?.reverse_charge_da_chiedere)).toBe(true);
    expect((r.documenti?.reverse_charge_da_chiedere as unknown[]).length).toBe(1);
    // Come il motore: il periodo non si dichiara calcolabile, e il motivo è scritto.
    expect(r.calcolabile).toBe(false);
    expect(r.motivo).toMatch(/reverse charge/i);
    // I registri restano in vista: il numero si legge, ma non si certifica.
    expect(r.registri.length).toBe(4);
  });

  it("un periodo pulito resta calcolabile", async () => {
    expect((await riepilogo(2026, 10)).calcolabile).toBe(true);
  });
});

describe("una sola implementazione della regola", () => {
  it("iva_rc_aliquota è la stessa funzione del motore, lettera per lettera", () => {
    const corpo = (file: string) => {
      const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
      const da = sql.indexOf("CREATE OR REPLACE FUNCTION public.iva_rc_aliquota(");
      const a = sql.indexOf("$fn$;", da);
      expect(da, `iva_rc_aliquota non è in ${file}`).toBeGreaterThan(-1);
      expect(a).toBeGreaterThan(da);
      return sql.slice(da, a + 5);
    };
    expect(corpo("20290725100000_iva_riepilogo_registri_aliquota_reverse_charge.sql"))
      .toBe(corpo("20290723100000_iva_reverse_charge_aliquota_non_presunta.sql"));
  });
});
