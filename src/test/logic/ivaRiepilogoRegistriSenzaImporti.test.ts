/// <reference types="node" />
/**
 * P0-2 dell'audit del 30/11/2026 (`docs/audit-indipendente-sistema-iva-20261130.md`).
 *
 * Un periodo senza importi non è un periodo a zero. Marzo 2026 di Edilizia
 * Scavolo ha 69 acquisti e 3 vendite col `riepilogo_iva` vuoto e
 * imponibile/imposta NULL: `iva_riepilogo_registri` si dichiarava
 * `calcolabile: true` e stampava quattro registri a 0,00 senza un avviso,
 * mentre il motore della liquidazione, sugli stessi dati, si bloccava.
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
  "20290725100100_iva_riepilogo_registri_documenti_senza_riepilogo.sql",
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

const riepilogo = async (anno: number, periodo: number): Promise<Riepilogo> =>
  (await db.query<{ r: Riepilogo }>("select iva_riepilogo_registri($1, $2, $3) as r", [company, anno, periodo]))
    .rows[0].r;

const registro = (r: Riepilogo, chiave: string): Registro => {
  const reg = r.registri.find((x) => x.chiave === chiave);
  if (!reg) throw new Error(`registro ${chiave} assente`);
  return reg;
};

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

  // ---- Marzo 2026: documenti senza riepilogo IVA e senza importi.
  //      Come in produzione: `riepilogo_iva` vuoto, imponibile e imposta NULL.
  for (const g of ["02", "03", "04"]) await acquisto(`2026-03-${g}`, []);
  await vendita("2026-03-20", []);

  // ---- Aprile 2026: un documento senza riepilogo ma CON i totali. Entra sul
  //      totale IVA, e anche questo va detto: il registro non è completo.
  await acquisto("2026-04-10", [], { imponibile_totale: 1000, iva_totale: 220 });

  // ---- Giugno 2026: entrambi i guai insieme — un documento senza riepilogo
  //      e un reverse charge senza aliquota. Nessuno dei due deve coprire
  //      l'altro: chi risolve il primo deve vedere il secondo.
  await acquisto("2026-06-10", []);
  await acquisto("2026-06-11", [{ natura: "N6.7", aliquota: "0", imponibile: "7000", imposta: "0" }]);

  // ---- Maggio 2026: un periodo in regola.
  await acquisto("2026-05-10", [{ aliquota: "22", imponibile: "1000", imposta: "220" }]);

  await db.exec("set role authenticated");
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe("P0-2 — un periodo senza importi non è un periodo a zero", () => {
  it("marzo 2026 non si dichiara calcolabile e dice quanti documenti mancano", async () => {
    const r = await riepilogo(2026, 3);
    expect(r.calcolabile).toBe(false);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(3);
    expect(r.documenti?.vendite_senza_riepilogo).toBe(1);
    expect(r.motivo).toMatch(/4 documenti/);
    expect(r.avvisi?.join(" ")).toMatch(/riepilogo IVA/i);
  });

  it("un periodo davvero senza documenti resta calcolabile: zero è il suo numero", async () => {
    const r = await riepilogo(2026, 1);
    expect(r.calcolabile).toBe(true);
    expect(r.documenti?.acquisti).toBe(0);
    expect(r.documenti?.vendite).toBe(0);
  });
});

describe("i motivi non si coprono a vicenda", () => {
  it("giugno 2026: dice sia il reverse charge sia il riepilogo che manca", async () => {
    const r = await riepilogo(2026, 6);
    expect(r.calcolabile).toBe(false);
    expect(r.motivo).toMatch(/reverse charge/i);
    expect(r.motivo).toMatch(/riepilogo IVA/i);
    expect(r.documenti?.reverse_charge_aliquota_ignota).toBe(1);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(1);
    // Tre avvisi: l'aliquota che manca, il riepilogo che manca, e
    // l'imponibile del reverse charge finito sotto «—» perché senza aliquota
    // non c'è un codice da dedurre.
    expect(r.avvisi?.length).toBe(3);
    expect(r.avvisi?.join(" ")).toMatch(/non si presume/);
    expect(r.avvisi?.join(" ")).toMatch(/senza dettaglio per aliquota/);
  });
});

describe("il registro resta utile quando è in regola", () => {
  it("maggio 2026: un periodo completo si dichiara calcolabile", async () => {
    const r = await riepilogo(2026, 5);
    expect(r.calcolabile).toBe(true);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(0);
    expect(r.motivo).toBeUndefined();
  });

  it("un documento senza riepilogo ma coi totali ferma comunque il certificato", async () => {
    const r = await riepilogo(2026, 4);
    expect(r.calcolabile).toBe(false);
    expect(r.documenti?.acquisti_senza_riepilogo).toBe(1);
    expect(r.documenti?.documenti_senza_importi).toBe(0);
    // Il totale c'è: entra sul totale IVA, e l'avviso non parla di importi mancanti.
    expect(Number(registro(r, "acquisti_1").totale.imposta)).toBe(220);
    expect(r.avvisi?.join(" ")).not.toMatch(/importi totali/);
  });
});
