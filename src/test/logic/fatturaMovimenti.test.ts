import { describe, expect, it } from "vitest";
import { confrontaTotale, fattureProposte, fornitoreTipico, quoteFattura, statoDivisione, type FatturaMezzi } from "@/lib/mezzi/fatturaMovimenti";

const f = (id: string, imponibile: number, totale: number, x: Partial<FatturaMezzi> = {}): FatturaMezzi => ({ id, numero: id, data: "2026-10-31", fornitore: "TELEPASS S.P.A.", imponibile, totale, suOrdine: false, costo: null, ...x });
const commesse = [{ order_id: "a", importo: 20 }, { order_id: "b", importo: 10 }];

describe("dal file alla fattura", () => {
  it("riconosce il file con e senza IVA", () => {
    expect(confrontaTotale(122, [f("1", 100, 122)])).toMatchObject({ torna: true, conIva: true });
    expect(confrontaTotale(100, [f("1", 100, 122)])).toMatchObject({ torna: true, conIva: false });
    expect(confrontaTotale(122, [f("1", 50, 61), f("2", 50, 61)]).torna).toBe(true);
    expect(confrontaTotale(340, [f("1", 299.18, 365)])).toMatchObject({ torna: false, differenza: 25 });
    expect(confrontaTotale(340, []).torna).toBe(false);
  });
  it("divide l'imponibile al centesimo e lascia fuori le spese generali", () => {
    expect(quoteFattura(commesse, 40, 32.79)).toEqual([{ order_id: "a", importo: 16.39 }, { order_id: "b", importo: 8.2 }]);
    expect(quoteFattura(commesse, 40, 0)).toEqual([]);
    expect(quoteFattura([], 40, 32)).toEqual([]);
  });
  it("la somma non supera mai l'imponibile, qualunque sia la divisione", () => {
    for (let n = 1; n < 40; n++) for (const base of [0.05, 9.34, 27.31, 1000.01]) {
      const c = Array.from({ length: n }, (_, i) => ({ order_id: `${i}`, importo: 1 + (i * 7) % 13 / 3 }));
      const tot = c.reduce((s, x) => s + x.importo, 0);
      expect(Math.round(quoteFattura(c, tot, base).reduce((s, q) => s + q.importo, 0) * 100)).toBe(Math.round(base * 100));
    }
  });
  it("sa se è già divisa così, o in un altro modo", () => {
    const quote = quoteFattura(commesse, 30, 30);
    const costo = (allocations: unknown, order_id: string | null = null, quota_magazzino: number | null = null) => ({ order_id, allocations, quota_magazzino });
    expect(statoDivisione(f("1", 30, 36.6), quote)).toBe("da_dividere");
    expect(statoDivisione(f("1", 30, 36.6, { costo: costo([{ order_id: "b", pct: 33.3333, importo: 10 }, { order_id: "a", pct: 66.6667, importo: 20 }]) }), quote)).toBe("divisa");
    expect(statoDivisione(f("1", 30, 36.6, { costo: costo([], "a") }), quote)).toBe("diversa");
    expect(statoDivisione(f("1", 30, 36.6, { costo: costo([], "a") }), [{ order_id: "a", importo: 30 }])).toBe("divisa");
    expect(statoDivisione(f("1", 30, 36.6, { costo: costo([], null, 5) }), quote)).toBe("diversa");
  });
  it("propone una fattura solo se è l'unica che torna", () => {
    const giusta = f("1", 24.59, 30), canone = f("2", 27.31, 33.32);
    expect(fattureProposte([canone, giusta], "pedaggio", 30, commesse)).toEqual(["1"]);
    expect(fattureProposte([giusta, f("3", 24.59, 30)], "pedaggio", 30, commesse)).toEqual([]);
    expect(fattureProposte([{ ...giusta, fornitore: "Ferramenta Rossi" }], "pedaggio", 30, commesse)).toEqual([]);
    expect(fattureProposte([{ ...giusta, suOrdine: true }], "pedaggio", 30, commesse)).toEqual([]);
  });
  it("una fattura tutta su una commessa non basta a dirla divisa", () => {
    const una = [{ order_id: "a", importo: 30 }], costo: FatturaMezzi["costo"] = { order_id: "a", allocations: [], quota_magazzino: null };
    expect(fattureProposte([f("canone", 100, 122, { costo })], "pedaggio", 30, una)).toEqual([]);
    expect(fattureProposte([f("altro", 500, 610, { costo, fornitore: "Ferramenta Rossi" })], "pedaggio", 30, una)).toEqual([]);
    expect(fattureProposte([f("giusta", 24.59, 30, { costo })], "pedaggio", 30, una)).toEqual(["giusta"]);
  });
  it("riconosce i fornitori senza confondere i nomi simili", () => {
    expect(fornitoreTipico("Autostrade per l'Italia", "pedaggio")).toBe(true);
    expect(fornitoreTipico("ENI FUEL SPA", "carburante")).toBe(true);
    for (const n of ["GOCCE DI CAFFE' DI ZENI LORENA", "AIP Srl", "EDIL CARTONGESSO SRL", "EVOLUTA S.R.L.", null]) expect(fornitoreTipico(n, "carburante")).toBe(false);
  });
});
