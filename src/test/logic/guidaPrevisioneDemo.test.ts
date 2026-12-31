import { expect, it } from "vitest";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";

// Q137. Importi dell’esportazione demo. Ricavi invariati e nessun nuovo impegno.
function scenario(libero: number | null) {
  return previsioneAFinire({
    ricavi: { budget: 93065.73, maturati: 93065.73, finali: 93065.73 },
    voci: [
      { key: "materiali", label: "Materiali", budget: 40018.26, maturato: 40018.26, coperto: 0, libero: 0 },
      { key: "subappalti", label: "Prestazioni esterne", budget: 32573.01, maturato: 32573.01, coperto: 0, libero: 0 },
      { key: "noleggi", label: "Noleggi e mezzi", budget: null, maturato: 2326.64, coperto: 0, libero },
    ],
    struttura: { budget: null, maturata: 6472.32, futura: 0 },
  });
}

it("Q137 distingue la stima mancante dallo zero e conserva il budget con altri 500 euro di noleggio", () => {
  const iniziale = scenario(null);
  expect(iniziale.costiDiretti.finale).toBeNull();
  expect(iniziale.costiFinaliNoti).toBe(74917.91);
  expect(iniziale.margineDirettoMassimo).toBe(18147.82);
  expect(iniziale.margineDopoStrutturaMassimo).toBe(11675.50);
  for (const extra of [0, 500]) {
    const p = scenario(extra);
    expect(p.costiDiretti.budget).toBe(72591.27);
    expect(p.costiDiretti.consuntivo).toBe(74917.91);
    expect(p.costiDiretti.finale).toBeCloseTo(74917.91 + extra, 2);
    expect(p.margineDopoStruttura.finale).toBeCloseTo(11675.50 - extra, 2);
  }
});
