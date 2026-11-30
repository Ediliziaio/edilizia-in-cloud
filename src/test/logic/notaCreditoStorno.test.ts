// @vitest-environment jsdom
/**
 * Nota di credito ricevuta → fattura da stornare (04/11/2026, caso F): i conti della scelta a mano.
 * Chi PROPONE la fattura è il database (`nota_credito_proposta`), provato in
 * src/test/logic/notaCreditoProposta.test.ts su un Postgres in memoria. Il comportamento su rate e
 * costo sta nel database ed è provato in transazione annullata.
 */
import { describe, expect, it } from "vitest";
import {
  capienza, importoNotaCredito, numeroNormalizzato, problemaQuote, quotaIniziale, riassumiStorni,
  type FatturaCandidata,
} from "@/lib/fatturazione/notaCreditoStorno";

const f = (id: string, numero: string, totale: number, extra: Partial<FatturaCandidata> = {}): FatturaCandidata =>
  ({ id, numero_fattura: numero, data_fattura: "2026-01-10", totale_documento: totale, ...extra });

describe("il numero della fattura citata", () => {
  it.each([
    ["FATTURA nr. 20/2026", "20/2026"],
    ["Fattura n. 20/2026", "20/2026"],
    ["FT 12", "12"],
    ["n° 7/FE", "7/FE"],
    ["FPR 13/26", "FPR13/26"],
    ["  0916534503 ", "0916534503"],
    ["ITMP/25/02647", "ITMP/25/02647"],
  ])("%s → %s", (scritto, atteso) => expect(numeroNormalizzato(scritto)).toBe(atteso));

  it("gli zeri davanti non si toccano: 0012 e 12 possono essere fatture diverse", () => {
    expect(numeroNormalizzato("0012")).not.toBe(numeroNormalizzato("12"));
  });
  it("una sigla non è una parola da togliere", () => {
    expect(numeroNormalizzato("NC 12")).toBe("NC12");
    expect(numeroNormalizzato("FTE12")).toBe("FTE12");
  });
});

describe("gli importi quando si scegli a mano", () => {
  // Come si spalmano gli importi su più fatture, e cosa accade a una nota più grande della
  // fattura, lo decide ora `nota_credito_proposta`: si prova in notaCreditoProposta.test.ts.
  it("cinque note sulla stessa fattura: la capienza tiene conto di quanto è già stornato", () => {
    expect(capienza(f("a", "V25215599", 667.95, { stornato: 549 }))).toBe(118.95);
  });
  it("una fattura già stornata del tutto non ha più capienza", () => {
    expect(capienza(f("a", "A", 100, { stornato: 100 }))).toBe(0);
  });
  it("la quota è quanto manca alla nota, fino a quanto la fattura può ricevere", () => {
    expect(quotaIniziale(f("a", "A", 100), 150, 0)).toBe(100);
    expect(quotaIniziale(f("a", "A", 100), 150, 100)).toBe(50);
    expect(quotaIniziale(f("a", "A", 100), 150, 150)).toBe(0);
  });
});

describe("quanto vale una nota, con entrambi i segni", () => {
  it.each([
    [{ totale_documento: 61 }, 61],
    [{ totale_documento: -61 }, 61],
    [{ totale_documento: "-31.39" }, 31.39],
    [{ totale_documento: 0, imponibile_totale: -50, iva_totale: -11 }, 61],
    [{ totale_documento: 122, ritenuta_importo: 20 }, 102],
    [{ totale_documento: -122, ritenuta_importo: -20 }, 102],
    [{}, 0],
  ])("%j → %d", (nota, atteso) => expect(importoNotaCredito(nota)).toBe(atteso));
});

describe("le quote da salvare", () => {
  it("devono esserci, essere positive e stare nella fattura e nella nota", () => {
    expect(problemaQuote([], 100)).toMatch(/almeno una/);
    expect(problemaQuote([{ importo: 0, capienza: 100 }], 100)).toMatch(/importo/);
    expect(problemaQuote([{ importo: 120, capienza: 100 }], 200)).toMatch(/supera/);
    expect(problemaQuote([{ importo: 80, capienza: 100 }, { importo: 80, capienza: 100 }], 100)).toMatch(/superano/);
  });
  it("assegnare solo una parte della nota è permesso", () => {
    expect(problemaQuote([{ importo: 60, capienza: 100 }], 100)).toBeNull();
  });
  it("tollera il centesimo di arrotondamento", () => {
    expect(problemaQuote([{ importo: 100.01, capienza: 100 }], 100.01)).toBeNull();
  });
});

describe("il riepilogo per la pagina", () => {
  it("somma per nota e per fattura senza errori di virgola", () => {
    const { perNota, perFattura } = riassumiStorni([
      { nota_id: "n1", fattura_id: "a", importo: 0.1, credito_residuo: 0 },
      { nota_id: "n1", fattura_id: "b", importo: 0.2, credito_residuo: "0.05" },
      { nota_id: "n2", fattura_id: "a", importo: "10.00", credito_residuo: 0 },
    ]);
    expect(perNota.get("n1")).toEqual({ fatture: ["a", "b"], importo: 0.3, credito: 0.05 });
    expect(perFattura.get("a")).toEqual({ note: ["n1", "n2"], importo: 10.1 });
  });
});

