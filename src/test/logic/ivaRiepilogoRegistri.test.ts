/// <reference types="node" />
/**
 * Il «Riepilogo per registri IVA» contro i fogli veri dello studio di
 * Edilizia Scavolo & C. SRL: ottobre 2026 (quattro registri) e marzo 2026
 * (tre registri). I numeri qui sotto sono quelli stampati dallo studio, e la
 * funzione SQL è quella vera, ricostruita dalla migrazione.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const company = uuid(1);
const utente = uuid(2);
let db: PGlite;

interface Riga {
  codice: string;
  imponibile: number;
  imposta: number;
  imposta_detraibile: number;
  imposta_indetraibile: number;
  imposta_differita: number;
  non_imponibile_esente: number;
}
interface Registro {
  chiave: string;
  nome: string;
  lato: string;
  righe: Riga[];
  totale: Omit<Riga, "codice">;
}
interface Riepilogo {
  calcolabile: boolean;
  etichetta?: string;
  registri: Registro[];
  totali_lato: Record<string, Omit<Riga, "codice">>;
}

let n = 100;
/** Una fattura emessa, con il suo riepilogo IVA. */
const vendita = (data: string, righe: object[], extra: Record<string, unknown> = {}) =>
  db.query(
    `insert into documenti_fiscali (id, company_id, tipo, stato, numero, data_emissione, riepilogo_iva, fattura_ricevuta_id, totale_documento)
     values ($1, $2, $3, 'emessa', $4, $5, $6::jsonb, $7, $8)`,
    [uuid(++n), company, extra.tipo ?? "fattura", `V${n}`, data, JSON.stringify(righe),
     extra.fattura_ricevuta_id ?? null, extra.totale_documento ?? null],
  );
/** Una fattura ricevuta, detratta nel periodo che le si dà. */
const acquisto = (detrazione: string, righe: object[], extra: Record<string, unknown> = {}) =>
  db.query(
    `insert into fatture_ricevute (id, company_id, numero_fattura, data_fattura, data_detrazione, tipo_documento,
       cedente_piva, riepilogo_iva, integrazione, aliquota_reverse_charge, detraibilita_percentuale,
       imponibile_totale, iva_totale, totale_documento)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)`,
    [uuid(++n), company, `A${n}`, extra.data_fattura ?? detrazione, detrazione,
     extra.tipo_documento ?? "TD01", extra.piva ?? `IT${String(n).padStart(11, "0")}`,
     JSON.stringify(righe), extra.integrazione ?? false, extra.aliquota_reverse_charge ?? null,
     extra.detraibilita_percentuale ?? null, extra.imponibile_totale ?? null,
     extra.iva_totale ?? null, extra.totale_documento ?? null],
  );

const imponibile = (aliquota: number, base: number, imposta: number) => ({
  aliquota: String(aliquota), imponibile: String(base), imposta: String(imposta),
});
const senzaImposta = (natura: string, base: number) => ({
  natura, aliquota: "0", imponibile: String(base), imposta: "0",
});

const riepilogo = async (anno: number, periodo: number): Promise<Riepilogo> =>
  (await db.query<{ r: Riepilogo }>("select iva_riepilogo_registri($1, $2, $3) as r", [company, anno, periodo]))
    .rows[0].r;

const registro = (r: Riepilogo, chiave: string): Registro => {
  const reg = r.registri.find((x) => x.chiave === chiave);
  if (!reg) throw new Error(`registro ${chiave} assente`);
  return reg;
};
/** Le righe che hanno un movimento: lo studio stampa anche quelle a zero. */
const conMovimenti = (reg: Registro) =>
  reg.righe
    .filter((r) => Number(r.imponibile) || Number(r.imposta) || Number(r.non_imponibile_esente))
    .map((r) => [r.codice, Number(r.imponibile), Number(r.imposta),
                 Number(r.imposta_detraibile), Number(r.imposta_indetraibile), Number(r.non_imponibile_esente)]);
const totale = (reg: Registro) => [
  Number(reg.totale.imponibile), Number(reg.totale.imposta), Number(reg.totale.imposta_detraibile),
  Number(reg.totale.imposta_indetraibile), Number(reg.totale.non_imponibile_esente),
];

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(readFileSync("src/test/fixtures/iva_registri_base.sql", "utf8"));
  for (const f of ["20290720100000_iva_codici_anagrafica.sql", "20290720110000_iva_riepilogo_registri.sql",
    // P0-1 dell'audit: l'aliquota del reverse charge si prende, non si presume.
    "20290725100000_iva_riepilogo_registri_aliquota_reverse_charge.sql",
    // P0-2: un periodo senza riepiloghi non si dichiara calcolabile.
    "20290725100100_iva_riepilogo_registri_documenti_senza_riepilogo.sql"]) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
    // Le migrazioni sono idempotenti: si applicano due volte, come in produzione.
    await db.exec(sql);
    await db.exec(sql);
  }
  await db.exec(`select set_config('test.user', '${utente}', false), set_config('test.company', '${company}', false);
    insert into companies values ('${company}');
    insert into fiscalita_impostazioni_iva values ('${company}', 2026, 'mensile');`);
  await db.query("select iva_codici_precarica($1)", [company]);

  // ---- Ottobre 2026 ------------------------------------------------------
  await acquisto("2026-10-05", [imponibile(10, 493.63, 49.37)]);
  await acquisto("2026-10-06", [imponibile(22, 184726.45, 40639.88)]);
  await acquisto("2026-10-07", [imponibile(4, 2383.84, 95.35)]);
  // Reverse charge art. 17 c. 6: sulla fattura del fornitore l'imposta non
  // c'è, la mette l'integrazione. Compare in Acquisti 1 e in Vendite 3.
  await acquisto("2026-10-08", [{ natura: "N6.7", aliquota: "0", imponibile: "34000", imposta: "0" }],
    { aliquota_reverse_charge: 4, piva: "IT04000000001" });
  // Integrazioni intra CEE ricevute: Acquisti 1 e Vendite 2.
  await acquisto("2026-10-09", [imponibile(22, 139.73, 30.76)],
    { integrazione: true, tipo_documento: "TD18", piva: "DE111111111" });
  await acquisto("2026-10-10", [imponibile(22, 99.95, 22.0)],
    { integrazione: true, tipo_documento: "TD17", piva: "FR222222222" });
  await acquisto("2026-10-11", [senzaImposta("N1", 15.26)]);
  await acquisto("2026-10-12", [senzaImposta("N4", 141.6)]);
  // Nota di credito fuori campo: il motore le gira il segno.
  await acquisto("2026-10-13", [senzaImposta("N2.2", 83.19)],
    { tipo_documento: "TD04", totale_documento: 83.19, imponibile_totale: 83.19 });
  await acquisto("2026-10-14", [imponibile(10, 130.91, 13.09)], { detraibilita_percentuale: 0 });

  await vendita("2026-10-20", [imponibile(10, 150000, 15000)]);
  await vendita("2026-10-21", [imponibile(22, 4850, 1067)]);
  await vendita("2026-10-22", [imponibile(4, 230400, 9216)]);

  // ---- Marzo 2026 -------------------------------------------------------
  await acquisto("2026-03-05", [{ natura: "N6.7", aliquota: "0", imponibile: "4500", imposta: "0" }],
    { aliquota_reverse_charge: 10, piva: "IT04000000002" });
  await acquisto("2026-03-06", [imponibile(22, 180478.91, 39705.44)]);
  await acquisto("2026-03-07", [imponibile(4, 3173.44, 126.94)]);
  await acquisto("2026-03-08", [senzaImposta("N1", 49.3)]);
  await acquisto("2026-03-09", [senzaImposta("N4", 52.6)]);
  await acquisto("2026-03-10", [senzaImposta("N2.2", 12.99)]);
  await acquisto("2026-03-11", [imponibile(10, 130.91, 13.09)], { detraibilita_percentuale: 0 });

  await vendita("2026-03-20", [imponibile(22, 168010.48, 36962.31)]);
  await vendita("2026-03-21", [imponibile(4, 86280, 3451.2)]);

  await db.exec("set role authenticated");
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe("ottobre 2026", () => {
  it("Acquisti 1 — una riga per codice, coi totali dello studio", async () => {
    const reg = registro(await riepilogo(2026, 10), "acquisti_1");
    expect(conMovimenti(reg)).toEqual([
      ["10", 493.63, 49.37, 49.37, 0, 0],
      ["22", 184726.45, 40639.88, 40639.88, 0, 0],
      ["4", 2383.84, 95.35, 95.35, 0, 0],
      ["4RE", 34000, 1360, 1360, 0, 0],
      ["CE22", 139.73, 30.76, 30.76, 0, 0],
      ["CS22", 99.95, 22, 22, 0, 0],
      ["EL15", 0, 0, 0, 0, 15.26],
      ["ES10", 0, 0, 0, 0, 141.6],
      ["FCI", 0, 0, 0, 0, -83.19],
      ["ND10", 130.91, 13.09, 0, 13.09, 0],
    ]);
    expect(totale(reg)).toEqual([221974.51, 42210.45, 42197.36, 13.09, 73.67]);
  });

  it("Vendite 1 — i documenti emessi", async () => {
    const reg = registro(await riepilogo(2026, 10), "vendite_1");
    expect(conMovimenti(reg)).toEqual([
      ["10", 150000, 15000, 0, 0, 0],
      ["22", 4850, 1067, 0, 0, 0],
      ["4", 230400, 9216, 0, 0, 0],
    ]);
    expect(totale(reg).slice(0, 2)).toEqual([385250, 25283]);
  });

  it("Vendite 2 — le autofatture intra CEE, con gli stessi numeri degli acquisti", async () => {
    const reg = registro(await riepilogo(2026, 10), "vendite_2");
    expect(conMovimenti(reg)).toEqual([
      ["CE22", 139.73, 30.76, 0, 0, 0],
      ["CS22", 99.95, 22, 0, 0, 0],
    ]);
    expect(totale(reg).slice(0, 2)).toEqual([239.68, 52.76]);
  });

  it("Vendite 3 — il reverse charge, con gli stessi numeri degli acquisti", async () => {
    const reg = registro(await riepilogo(2026, 10), "vendite_3");
    expect(conMovimenti(reg)).toEqual([["4RE", 34000, 1360, 0, 0, 0]]);
    expect(totale(reg).slice(0, 2)).toEqual([34000, 1360]);
  });

  it("i totali per lato: i tre registri vendite insieme", async () => {
    const r = await riepilogo(2026, 10);
    expect([Number(r.totali_lato.vendite.imponibile), Number(r.totali_lato.vendite.imposta)])
      .toEqual([419489.68, 26695.76]);
    expect([Number(r.totali_lato.acquisti.imponibile), Number(r.totali_lato.acquisti.imposta)])
      .toEqual([221974.51, 42210.45]);
  });

  it("il doppio passaggio: imponibile e imposta identici nei due registri", async () => {
    const r = await riepilogo(2026, 10);
    const acq = registro(r, "acquisti_1").righe;
    for (const chiave of ["vendite_2", "vendite_3"]) {
      for (const riga of registro(r, chiave).righe) {
        const gemella = acq.find((x) => x.codice === riga.codice);
        expect(gemella, `${riga.codice} manca in Acquisti 1`).toBeDefined();
        expect([Number(riga.imponibile), Number(riga.imposta)])
          .toEqual([Number(gemella!.imponibile), Number(gemella!.imposta)]);
      }
    }
  });
});

describe("marzo 2026", () => {
  it("Acquisti 1 — coi totali dello studio", async () => {
    const reg = registro(await riepilogo(2026, 3), "acquisti_1");
    expect(conMovimenti(reg)).toEqual([
      ["10RE", 4500, 450, 450, 0, 0],
      ["22", 180478.91, 39705.44, 39705.44, 0, 0],
      ["4", 3173.44, 126.94, 126.94, 0, 0],
      ["EL15", 0, 0, 0, 0, 49.3],
      ["ES10", 0, 0, 0, 0, 52.6],
      ["FCI", 0, 0, 0, 0, 12.99],
      ["ND10", 130.91, 13.09, 0, 13.09, 0],
    ]);
    expect(totale(reg)).toEqual([188283.26, 40295.47, 40282.38, 13.09, 114.89]);
  });

  it("Vendite 1 e Vendite 3, col totale dei registri vendite", async () => {
    const r = await riepilogo(2026, 3);
    expect(conMovimenti(registro(r, "vendite_1"))).toEqual([
      ["22", 168010.48, 36962.31, 0, 0, 0],
      ["4", 86280, 3451.2, 0, 0, 0],
    ]);
    expect(totale(registro(r, "vendite_1")).slice(0, 2)).toEqual([254290.48, 40413.51]);
    expect(conMovimenti(registro(r, "vendite_3"))).toEqual([["10RE", 4500, 450, 0, 0, 0]]);
    expect([Number(r.totali_lato.vendite.imponibile), Number(r.totali_lato.vendite.imposta)])
      .toEqual([258790.48, 40863.51]);
  });

  it("un codice movimentato nell'anno c'è anche a zero: 4RE a marzo è una riga vuota", async () => {
    const reg = registro(await riepilogo(2026, 3), "acquisti_1");
    const vuota = reg.righe.find((x) => x.codice === "4RE");
    expect(vuota).toBeDefined();
    expect([Number(vuota!.imponibile), Number(vuota!.imposta), Number(vuota!.non_imponibile_esente)])
      .toEqual([0, 0, 0]);
    // Un codice mai movimentato nell'anno non si inventa.
    expect(reg.righe.some((x) => x.codice === "22RE")).toBe(false);
  });
});

describe("permessi e casi limite", () => {
  it("senza il permesso di contabilità non restituisce niente", async () => {
    await db.exec("select set_config('test.leggere', 'false', false)");
    await expect(riepilogo(2026, 10)).rejects.toThrow(/Accesso negato/);
    await db.exec("select set_config('test.leggere', 'true', false)");
  });

  it("anon non può eseguirla", async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      "select has_function_privilege('anon', 'public.iva_riepilogo_registri(uuid,integer,integer)', 'execute') as ok");
    expect(rows[0].ok).toBe(false);
  });

  it("un periodo fuori dalla periodicità è un errore, non zero", async () => {
    await expect(riepilogo(2026, 13)).rejects.toThrow(/Periodo non valido/);
  });

  it("senza impostazioni IVA dell'anno lo dice invece di calcolare", async () => {
    const r = await riepilogo(2025, 1);
    expect(r.calcolabile).toBe(false);
  });

  it("un periodo senza movimenti dà quattro registri a zero", async () => {
    const r = await riepilogo(2026, 1);
    expect(r.registri.map((x) => x.chiave)).toEqual(["acquisti_1", "vendite_1", "vendite_2", "vendite_3"]);
    for (const reg of r.registri) expect(totale(reg)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("la testata", () => {
  it("il mese è in italiano, qualunque sia il locale del server", async () => {
    expect((await riepilogo(2026, 10)).etichetta).toBe("Ottobre 2026");
    expect((await riepilogo(2026, 3)).etichetta).toBe("Marzo 2026");
  });
});
