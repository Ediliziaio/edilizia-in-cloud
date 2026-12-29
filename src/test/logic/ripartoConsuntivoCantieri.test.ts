import { describe, expect, it } from "vitest";
import { confrontoSal, quotaSimulata } from "@/lib/orders/consuntivoCommessa";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";
import { orePersoneRapportino } from "@/lib/campo/orePersone";

describe("Riparto della struttura su due commesse", () => {
  it.each([
    { oreB: 360, quotaA: 1080, quotaB: 6480, margineA: 3000, margineB: -3000 },
    { oreB: 300, quotaA: 1260, quotaB: 6300, margineA: 2820, margineB: -900 },
  ])("con $oreB ore su B conserva il costo fisso e i margini individuali", caso => {
    const oreA = 60;
    const quotaA = quotaSimulata(7560, oreA, oreA + caso.oreB);
    const quotaB = quotaSimulata(7560, caso.oreB, oreA + caso.oreB);
    expect([quotaA, quotaB]).toEqual([caso.quotaA, caso.quotaB]);
    expect(quotaA + quotaB).toBe(7560);
    expect(confrontoSal(12000, 6000 + oreA * 32 + quotaA, 0)?.margine).toBe(caso.margineA);
    expect(confrontoSal(30000, 15000 + caso.oreB * 32 + quotaB, 0)?.margine).toBe(caso.margineB);
  });

  it("distingue ore persona e durata del turno nel costo della squadra", () => {
    const ore = orePersoneRapportino({
      ore_lavorate: 8,
      presenze: [{ employee_id: "a", ore: 8 }, { employee_id: "b", ore: 8 }],
    });
    expect(ore).toBe(16);
    expect(quotaSimulata(7560, ore, 420)).toBe(288);
  });

  it("il prezzo minimo per il 15% sul ricavo supera la soglia per un centesimo", () => {
    expect(confrontoSal(38823.52, 33000, 0)?.pct).toBeLessThan(15);
    expect(confrontoSal(38823.53, 33000, 0)?.pct).toBeGreaterThanOrEqual(15);
  });

  it.each([0, 2000, 6000])("trasferire %i euro da impegno a costo non cambia la perdita prevista", trasferito => {
    const risultato = previsioneAFinire({
      ricavi: { budget: 30000, maturati: 15000, finali: 30000 },
      voci: [{
        key: "materiali", label: "Costi diretti", budget: 26520,
        maturato: 14000 + trasferito, coperto: 6000 - trasferito, libero: 8000,
      }],
      struttura: { budget: 6480, maturata: 3240, futura: 3240 },
    });
    expect(risultato.costiDiretti.finale).toBe(28000);
    expect(risultato.struttura.finale).toBe(6480);
    expect(risultato.margineDopoStruttura.finale).toBe(-4480);
  });
});
