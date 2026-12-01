import { describe, expect, it } from "vitest";
import { prospettoLiquidazione, type ManualiLiquidazione } from "@/lib/contabilita/prospettoLiquidazione";
import { xmlLipe, type ComunicazioneLipe, type RighiLipe } from "@/lib/contabilita/lipeXml";

const righi = (p: Partial<RighiLipe> = {}): RighiLipe => ({
  vp2: 419489.68, vp3: 221974.51, vp4: 26695.76, vp5: 42197.36,
  vp6_debito: 0, vp6_credito: 15501.6,
  vp7: 0, vp8: 61258.64, vp9: 0, vp10: 0, vp11: 0, vp12: 0, vp13: 0, vp13_metodo: null,
  vp14_debito: 0, vp14_credito: 76760.24, ...p,
});
const voce = (manuali: ManualiLiquidazione | undefined, chiave: string) =>
  prospettoLiquidazione(righi(), manuali).voci.find((v) => v.chiave === chiave);

describe("prospetto finale della liquidazione IVA", () => {
  it("senza le voci a mano il prospetto è il VP14 (Scavolo, ottobre 2026)", () => {
    const p = prospettoLiquidazione(righi());
    expect(p.attivita).toEqual({ ivaVendite: 26695.76, ivaAcquisti: 42197.36, saldo: -15501.6 });
    expect(p.saldoFinale).toBeCloseTo(-76760.24, 2);
    expect(p.importoFinale).toBeCloseTo(-76760.24, 2);
    // Lo stesso numero che va in VP14 come credito: il prospetto legge i righi, non li rifà.
    expect(-p.importoFinale).toBeCloseTo(righi().vp14_credito, 2);
  });

  it("le voci nuove entrano nel saldo finale e nell'importo da versare", () => {
    const p = prospettoLiquidazione(righi(), {
      credito_infrannuale_rimborso: 10000,
      credito_infrannuale_compensazione: 5000,
      crediti_diversi: 1000,
      iva_versata_f24: 500,
      importo_versato: 0,
      versamento_banca: "Intesa Sanpaolo",
    });
    // −15.501,60 (periodo) −61.258,64 (credito precedente) +10.000 +5.000 −1.000
    expect(p.saldoFinale).toBeCloseTo(-62760.24, 2);
    // e poi −500 di F24 già versato
    expect(p.importoFinale).toBeCloseTo(-63260.24, 2);
  });

  it("gli interessi dei trimestrali si sommano dopo il saldo finale", () => {
    const r = righi({ vp6_debito: 2000, vp6_credito: 0, vp8: 0, vp12: 20, vp14_debito: 2020, vp14_credito: 0 });
    const p = prospettoLiquidazione(r, { iva_versata_f24: 1000 });
    expect(p.saldoFinale).toBeCloseTo(2000, 2);
    expect(p.importoFinale).toBeCloseTo(1020, 2);
  });

  it("una riga non compilata resta vuota, uno zero scritto resta zero", () => {
    expect(voce(undefined, "crediti_diversi")?.valore).toBeNull();
    expect(prospettoLiquidazione(righi(), {}).altriDati.find((v) => v.chiave === "importo_versato")?.valore).toBeNull();
    expect(voce({ crediti_diversi: 0 }, "crediti_diversi")?.valore).toBe(0);
    // Anche i righi VP a zero restano vuoti: zero è un dato, l'assenza no.
    expect(voce(undefined, "acconto")?.valore).toBeNull();
    expect(voce(undefined, "credito_annuale")?.valore).toBeNull();
    expect(voce(undefined, "saldo_periodo")?.valore).toBeCloseTo(-15501.6, 2);
  });

  it("le voci sono nell'ordine del foglio dello studio", () => {
    expect(prospettoLiquidazione(righi()).voci.map((v) => v.chiave)).toEqual([
      "saldo_periodo", "periodo_precedente", "credito_infrannuale_rimborso",
      "credito_infrannuale_compensazione", "acconto", "credito_annuale", "versamenti_auto",
      "crediti_imposta", "crediti_diversi", "credito_redditi", "credito_altre_periodicita",
      "gruppo_credito", "gruppo_debito", "saldo_finale", "iva_versata_f24", "interessi",
      "importo_finale",
    ]);
  });

  it("marzo 2026: 581,13 a debito meno 14.515,46 di credito precedente", () => {
    const p = prospettoLiquidazione(righi({
      vp4: 20000, vp5: 19418.87, vp6_debito: 581.13, vp6_credito: 0, vp8: 14515.46,
      vp14_debito: 0, vp14_credito: 13934.33,
    }));
    expect(p.attivita.saldo).toBeCloseTo(581.13, 2);
    expect(p.saldoFinale).toBeCloseTo(-13934.33, 2);
    expect(p.importoFinale).toBeCloseTo(-13934.33, 2);
  });

  it("credito Redditi, altre periodicit\u00e0 e gruppo entrano nel saldo finale", () => {
    const p = prospettoLiquidazione(righi({ vp6_debito: 10000, vp6_credito: 0, vp8: 0, vp14_debito: 10000, vp14_credito: 0 }), {
      credito_redditi: 1000, credito_altre_periodicita: 500, gruppo_credito: 300, gruppo_debito: 800,
    });
    // 10.000 \u2212 1.000 \u2212 500 \u2212 300 + 800
    expect(p.saldoFinale).toBeCloseTo(9000, 2);
    expect(p.importoFinale).toBeCloseTo(9000, 2);
  });

  it("\u00abAltri dati\u00bb si registra e non entra nel conto", () => {
    const manuali = {
      importo_versato: 76760.24, versamento_integrativo: 100, interessi_integrativo: 2,
      subforniture_periodo: 50, subforniture_precedente: 40, debito_intrattenimenti: 30,
      credito_annuale_disponibile: 20, credito_annuale_f24: 10, credito_annuale_residuo: 10,
    };
    const p = prospettoLiquidazione(righi(), manuali);
    expect(p.importoFinale).toBeCloseTo(prospettoLiquidazione(righi()).importoFinale, 2);
    expect(p.altriDati.map((v) => v.chiave)).toEqual(Object.keys(manuali));
    expect(p.altriDati.every((v) => v.informativa)).toBe(true);
    // Senza niente scritto, ogni riga del blocco resta vuota.
    expect(prospettoLiquidazione(righi()).altriDati.every((v) => v.valore === null)).toBe(true);
  });
});

describe("il file LIPE non cambia per le voci che l'Agenzia non chiede", () => {
  const ora = new Date("2026-11-20T10:00:00Z");
  const comunicazione = (r: RighiLipe): ComunicazioneLipe => ({
    anno: 2026, codiceFiscale: "50000010152", partitaIva: "50000010152",
    cfDichiarante: "RSSMRA80A01H501U", codiceCarica: "1", moduli: [{ mese: 10, righi: r }],
  });

  it("compilare crediti infrannuali, F24, importo versato ed estremi lascia l'XML identico", () => {
    const r = righi();
    const prima = xmlLipe(comunicazione(r), ora);
    const manuali: ManualiLiquidazione = {
      credito_infrannuale_rimborso: 10000, credito_infrannuale_compensazione: 5000,
      crediti_diversi: 1000, credito_redditi: 700, credito_altre_periodicita: 600,
      gruppo_credito: 300, gruppo_debito: 800, iva_versata_f24: 500,
      importo_versato: 76760.24, versamento_integrativo: 100, interessi_integrativo: 2,
      subforniture_periodo: 50, subforniture_precedente: 40, debito_intrattenimenti: 30,
      credito_annuale_disponibile: 20, credito_annuale_f24: 10, credito_annuale_residuo: 10,
      versamento_data: "2026-11-16", versamento_banca: "Intesa Sanpaolo",
      versamento_dipendenza: "Agenzia 12", versamento_cab: "01234",
    };
    // Il prospetto cambia…
    const p = prospettoLiquidazione(r, manuali);
    expect(p.importoFinale).not.toBeCloseTo(prospettoLiquidazione(r).importoFinale, 2);
    // …i righi VP no, e quindi nemmeno il file: niente di quello che si è scritto ci finisce.
    expect(xmlLipe(comunicazione(r), ora)).toBe(prima);
    expect(r).toEqual(righi());
    for (const atteso of ["10000,00", "5000,00", "1000,00", "500,00", "Intesa", "Agenzia 12", "01234", "16112026"]) {
      expect(prima).not.toContain(atteso);
    }
  });
});
