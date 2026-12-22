import { expect, it } from "vitest";
import { graficoRisultato } from "@/lib/orders/graficoRisultato";

const valori = { ricavi: 80000, costi: 49320, margineDiretto: 30680, struttura: 9000, margineDopo: 21680 };
it("collega ricavi, costi e struttura senza ricalcolare i saldi", () => {
  const righe = graficoRisultato(valori);
  expect(righe.map((r) => r.valore)).toEqual([80000, -49320, 30680, -9000, 21680]);
  expect(righe[1].sinistra).toBeCloseTo(38.35);
  expect(righe[3].sinistra).toBeCloseTo(27.1);
  expect(graficoRisultato(valori, true).map((r) => r.nome)).toEqual([
    "Ricavi",
    "Costi già certi",
    "Margine massimo",
  ]);
});
it("gestisce perdite, costi nulli, storni e ricavi mancanti", () => {
  for (const costi of [100, 0, -10]) {
    const righe = graficoRisultato({
      ricavi: 0,
      costi,
      margineDiretto: -costi,
      struttura: null,
      margineDopo: null,
    });
    expect(righe).toHaveLength(3);
    for (const r of righe) {
      expect(r.sinistra).toBeGreaterThanOrEqual(0);
      expect(r.larghezza + r.sinistra).toBeLessThanOrEqual(100);
    }
  }
  expect(
    graficoRisultato({ ...valori, ricavi: null, margineDiretto: null, struttura: null, margineDopo: null }),
  ).toHaveLength(1);
});
