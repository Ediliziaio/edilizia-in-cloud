/**
 * Lotto 1 della liquidazione IVA (30/11/2026): il codice dello storico.
 *
 * Le fatture già registrate non sono state riscritte. Il codice si deduce al
 * volo da aliquota, natura SDI e detraibilità — e questa è la prova che una
 * fattura al 10% indetraibile al 100% si legge `ND10`, non «10».
 *
 * La regola vive in due posti (TypeScript per la lettura, SQL per i riepiloghi
 * del lotto 2); che i due testi coincidano lo controlla
 * src/test/security/ivaCodici.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  aliquotaInCodice,
  codiceIvaDellaRiga,
  deduciCodiceIva,
  etichettaRegime,
  etichettaRegistro,
} from "@/lib/contabilita/ivaCodici";

describe("il codice IVA dedotto dallo storico", () => {
  it("un acquisto al 10% indetraibile al 100% è ND10", () => {
    expect(deduciCodiceIva({ aliquota: 10, detraibilita: 0, lato: "acquisti" })).toBe("ND10");
    expect(deduciCodiceIva({ aliquota: 4, detraibilita: 0, lato: "acquisti" })).toBe("ND4");
    expect(deduciCodiceIva({ aliquota: 22, detraibilita: 0, lato: "acquisti" })).toBe("ND22");
  });

  it("con l'IVA detraibile, anche solo in parte, il codice è l'aliquota", () => {
    expect(deduciCodiceIva({ aliquota: 10, detraibilita: 100, lato: "acquisti" })).toBe("10");
    // Una detraibilità parziale sta sulla fattura, non nel codice.
    expect(deduciCodiceIva({ aliquota: 22, detraibilita: 40, lato: "acquisti" })).toBe("22");
    expect(deduciCodiceIva({ aliquota: 4, lato: "acquisti" })).toBe("4");
  });

  it("l'indetraibilità è degli acquisti: in vendita non esiste", () => {
    expect(deduciCodiceIva({ aliquota: 22, detraibilita: 0, lato: "vendite" })).toBe("22");
  });

  it("il reverse charge in edilizia è 4RE, 10RE, 22RE", () => {
    expect(deduciCodiceIva({ aliquota: 4, natura: "N6.7", lato: "acquisti" })).toBe("4RE");
    expect(deduciCodiceIva({ aliquota: 10, natura: "N6.7", lato: "vendite" })).toBe("10RE");
    expect(deduciCodiceIva({ aliquota: 22, natura: "N6.3", lato: "acquisti" })).toBe("22RE");
    // Reverse charge senza aliquota di integrazione: nessun codice, non «RE» a caso.
    expect(deduciCodiceIva({ aliquota: null, natura: "N6.7", lato: "acquisti" })).toBeNull();
  });

  it("esente, escluso e fuori campo hanno il loro codice e nessuna aliquota", () => {
    expect(deduciCodiceIva({ aliquota: null, natura: "N4", lato: "vendite" })).toBe("ES10");
    expect(deduciCodiceIva({ aliquota: null, natura: "N1", lato: "acquisti" })).toBe("EL15");
    expect(deduciCodiceIva({ aliquota: null, natura: "N2.2", lato: "vendite" })).toBe("FCI");
    expect(deduciCodiceIva({ aliquota: null, natura: "n2.1", lato: "acquisti" })).toBe("FCI");
  });

  it("le integrazioni intra CEE si riconoscono dal tipo documento", () => {
    expect(deduciCodiceIva({ aliquota: 22, natura: "TD18", lato: "acquisti" })).toBe("CE22");
    expect(deduciCodiceIva({ aliquota: 22, natura: "TD19", lato: "acquisti" })).toBe("CE22");
    expect(deduciCodiceIva({ aliquota: 22, natura: "td17", lato: "acquisti" })).toBe("CS22");
  });

  it("dove l'insieme standard non ha un codice non ne inventa uno", () => {
    // N3 non imponibili, N5 regime del margine, N7 IVA assolta in altro stato UE.
    expect(deduciCodiceIva({ aliquota: null, natura: "N3.1", lato: "vendite" })).toBeNull();
    expect(deduciCodiceIva({ aliquota: null, natura: "N5", lato: "vendite" })).toBeNull();
    expect(deduciCodiceIva({ aliquota: 22, natura: "N7", lato: "vendite" })).toBeNull();
    expect(deduciCodiceIva({ aliquota: 0, detraibilita: 0, lato: "acquisti" })).toBeNull();
    expect(deduciCodiceIva({ aliquota: null, lato: "acquisti" })).toBeNull();
  });

  it("l'aliquota nel codice non porta zeri inutili", () => {
    expect(aliquotaInCodice(22)).toBe("22");
    expect(aliquotaInCodice(22.5)).toBe("22.5");
    expect(aliquotaInCodice(0)).toBeNull();
    expect(aliquotaInCodice(null)).toBeNull();
  });

  it("il codice salvato sulla riga batte quello dedotto, e si sa quale dei due è", () => {
    expect(codiceIvaDellaRiga("nd10", { aliquota: 22, detraibilita: 100 })).toEqual({ codice: "ND10", dedotto: false });
    expect(codiceIvaDellaRiga(null, { aliquota: 10, detraibilita: 0 })).toEqual({ codice: "ND10", dedotto: true });
    expect(codiceIvaDellaRiga("  ", { aliquota: null, natura: "N4" })).toEqual({ codice: "ES10", dedotto: true });
  });

  it("le etichette dei regimi e dei registri sono in italiano", () => {
    expect(etichettaRegime("reverse_charge")).toBe("Reverse charge");
    expect(etichettaRegime("intra_beni")).toBe("Intra CEE beni");
    expect(etichettaRegistro(null)).toBe("—");
    expect(etichettaRegistro("autofatture")).toBe("Autofatture (intra CEE)");
  });
});
