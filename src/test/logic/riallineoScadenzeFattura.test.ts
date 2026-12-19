import { describe, expect, it } from "vitest";
import { dataScadenzaDaGiorni, riallineaScadenzeAlTotale } from "@/lib/fatturazione/scadenzeFattura";
import type { ScadenzaPagamento } from "@/types/fatturazione";

const rata = (numero: number, data: string, importo: number): ScadenzaPagamento => ({
  numero_rata: numero,
  data_scadenza: data,
  importo,
  metodo_pagamento: "MP05",
  pagato: false,
});

describe("dataScadenzaDaGiorni", () => {
  it("30 giorni dal 9 dicembre arrivano all'8 gennaio, non al 9", () => {
    expect(dataScadenzaDaGiorni("2026-12-09", 30)).toBe("2027-01-08");
  });
  it("30gg e 60gg dal 30/11 danno 30/12 e 29/01, senza giorni in più", () => {
    expect(dataScadenzaDaGiorni("2026-11-30", 30)).toBe("2026-12-30");
    expect(dataScadenzaDaGiorni("2026-11-30", 60)).toBe("2027-01-29");
  });
});

describe("riallineaScadenzeAlTotale", () => {
  it("quando il totale era 0 (articoli non ancora inseriti) riparte in parti uguali", () => {
    const scadenze = [rata(1, "2026-12-30", 0), rata(2, "2027-01-29", 0)];
    const risultato = riallineaScadenzeAlTotale(scadenze, 0, 1000);
    expect(risultato.map(r => r.importo)).toEqual([500, 500]);
  });

  it("mantiene le proporzioni (30/30/40) quando il totale cresce dopo", () => {
    const scadenze = [rata(1, "a", 300), rata(2, "b", 300), rata(3, "c", 400)];
    const risultato = riallineaScadenzeAlTotale(scadenze, 1000, 1200);
    expect(risultato.map(r => r.importo)).toEqual([360, 360, 480]);
    expect(risultato.reduce((s, r) => s + r.importo, 0)).toBeCloseTo(1200, 2);
  });

  it("non tocca nulla se le rate erano già scostate a mano dal totale precedente", () => {
    const scadenze = [rata(1, "a", 100), rata(2, "b", 100)];
    const risultato = riallineaScadenzeAlTotale(scadenze, 1000, 1200);
    expect(risultato).toEqual(scadenze);
  });

  it("non fa nulla se il totale non è cambiato", () => {
    const scadenze = [rata(1, "a", 500), rata(2, "b", 500)];
    const risultato = riallineaScadenzeAlTotale(scadenze, 1000, 1000);
    expect(risultato).toEqual(scadenze);
  });

  it("senza scadenze non genera nulla", () => {
    expect(riallineaScadenzeAlTotale([], 0, 1000)).toEqual([]);
  });
});
