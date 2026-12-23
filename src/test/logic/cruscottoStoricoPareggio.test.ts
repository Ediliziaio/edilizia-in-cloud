import { describe, expect, it } from "vitest";
import { storicoPareggio } from "@/hooks/useBreakEvenHistorical";
import { readFileSync } from "node:fs";
import { valutaMargineSicurezza, valutaPortafoglio } from "@/lib/indicatoriGuida";

describe("Storico annuale del pareggio", () => {
  it("margine sui totali delle sole commesse con costi; il venduto le conta tutte", () => {
    const anni = storicoPareggio([
      { anno: 2025, venduto: 100_000, costi: 60_000, margine: 40_000 },
      { anno: 2025, venduto: 300_000, costi: 270_000, margine: 30_000 },
      { anno: 2025, venduto: 50_000, costi: 0, margine: 50_000 }, // senza costi: non è margine 100%
    ], 35_000);
    expect(anni).toHaveLength(1);
    const a = anni[0];
    expect(a.totalRevenue).toBe(450_000);
    expect(a.marginPercent).toBeCloseTo(17.5, 5); // 70.000 / 400.000, non la media di 40% e 10%
    expect(a.breakEven).toBeCloseTo(200_000, 5); // 35.000 / 0,175
    expect(a.reachedBreakEven).toBe(true);
    // contributo mensile 450.000/12 × 17,5% = 6.562,5 → 35.000 coperti al sesto mese
    expect(a.breakEvenMonthOfYear).toBe(6);
  });

  it("con margine non positivo il pareggio non esiste e l'anno non è «raggiunto»", () => {
    const [a] = storicoPareggio([{ anno: 2026, venduto: 100_000, costi: 120_000, margine: -20_000 }], 10_000);
    expect(a.marginPercent).toBe(-20);
    expect(a.breakEven).toBeNull();
    expect(a.reachedBreakEven).toBe(false);
    expect(a.breakEvenMonthOfYear).toBe(13);
  });

  it("senza commesse valutabili o senza costi fissi non inventa un pareggio", () => {
    const [senzaCosti] = storicoPareggio([{ anno: 2024, venduto: 80_000, costi: 0, margine: 80_000 }], 10_000);
    expect(senzaCosti.marginPercent).toBeNull();
    expect(senzaCosti.breakEven).toBeNull();
    expect(senzaCosti.reachedBreakEven).toBe(false);
    const [senzaFissi] = storicoPareggio([{ anno: 2024, venduto: 80_000, costi: 40_000, margine: 40_000 }], 0);
    expect(senzaFissi.breakEven).toBeNull();
    expect(senzaFissi.reachedBreakEven).toBe(false);
  });

  it("gli anni escono in ordine", () => {
    const anni = storicoPareggio([
      { anno: 2026, venduto: 1, costi: 1, margine: 0 },
      { anno: 2024, venduto: 1, costi: 1, margine: 0 },
    ], 1);
    expect(anni.map((a) => a.year)).toEqual([2024, 2026]);
  });
});

describe("Margine di sicurezza", () => {
  it("con margine non positivo dice il motivo vero, non «mancano i costi fissi»", () => {
    const i = valutaMargineSicurezza(500_000, 0, "margine_non_positivo");
    expect(i.stato).toBe("allarme");
    expect(i.valore).toBeNull();
    expect(i.valoreAssente).toBe(true);
    expect(i.mancanti).toBeUndefined();
    expect(i.dettaglio).toMatch(/margine positivo/);
  });

  it("senza costi fissi resta «dato mancante»", () => {
    const i = valutaMargineSicurezza(500_000, 0, "dati_mancanti");
    expect(i.stato).toBe("nd");
    expect(i.mancanti?.length).toBe(1);
  });

  it("col pareggio calcolabile il numero è quello di prima", () => {
    expect(valutaMargineSicurezza(200_000, 100_000, "calcolabile").valore).toBe(50);
    expect(valutaMargineSicurezza(200_000, 100_000).valore).toBe(50);
  });

  it("un'azienda con pochi mesi di commesse non va in allarme se ogni mese supera il pareggio", () => {
    // 23/12/2026: 96.000 € in due mesi e mezzo contro il pareggio di un anno intero davano −116%
    // e «Allarme», mentre il riquadro accanto diceva 19.586 € sopra il punto di pareggio.
    const i = valutaMargineSicurezza(36_899, 17_313, "calcolabile");
    expect(i.valore).toBe(53);
    expect(i.stato).toBe("ok");
    expect(i.dettaglio.replace(/\s/g, " ")).toBe("Acquisito in media 36.899 € al mese contro un pareggio di 17.313 € al mese.");
  });

  it("indicatori e punto di pareggio leggono la stessa media mensile", () => {
    const hook = readFileSync("src/hooks/useIndicatoriGuida.ts", "utf8");
    expect(hook).toContain("valutaMargineSicurezza(margin.currentMonthlyRevenue, margin.breakEvenRevenue, margin.statoPareggio)");
    expect(hook).toContain("g?.portafoglio_commesse ?? 0, margin.currentMonthlyRevenue)");
    expect(hook).not.toContain("conVendutoMensile: false");
    // Finché le date di vendita non sono lette la media non c'è: non si mostra quella provvisoria.
    const margini = readFileSync("src/hooks/useMarginData.ts", "utf8");
    expect(margini).toMatch(/const isLoading =[^;]*loadingGiorni/);
    expect(margini).toMatch(/const isError =[^;]*errGiorni/);
  });

  it("il lavoro in portafoglio si misura sullo stesso ritmo", () => {
    expect(valutaPortafoglio(45_260, 28, 36_899).valore).toBe(1.2);
  });
});
