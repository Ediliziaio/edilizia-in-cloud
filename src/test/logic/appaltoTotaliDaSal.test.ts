import { describe, expect, it } from "vitest";
import { totaliDaSalClassici } from "@/lib/appalto/rendiconto";

/** Commessa in appalto coi SAL classici (08/12/2026): l'intestazione diceva «Rendicontato 0 €». */
describe("i totali di una commessa in appalto dai SAL classici", () => {
  const sal = [
    { numero_sal: 1, stato: "emesso", importo_totale: 39_200 },
    { numero_sal: 3, stato: "emesso", importo_totale: "163200.00" },
    { numero_sal: 2, stato: "approvato", importo_totale: 104_550 },
    { numero_sal: 4, stato: "bozza", importo_totale: 171_925.4 },
  ];

  it("il maturato è il cumulativo dell'ultimo SAL emesso, non la somma", () => {
    const t = totaliDaSalClassici(sal);
    expect(t.rendicontato).toBe(163_200);
    expect(t.chiuso).toBe(163_200);
    expect(t.salEmessi).toBe(3);
    expect(t.fonte).toBe("sal");
  });

  it("la bozza vale per la sua quota nuova", () => {
    expect(totaliDaSalClassici(sal).inBozza).toBe(8_725.4);
  });

  it("costi e margine restano non noti, non zero", () => {
    const t = totaliDaSalClassici(sal);
    expect(t.costo).toBeNull();
    expect(t.margine).toBeNull();
    expect(t.marginePct).toBeNull();
  });

  it("con la sola bozza il maturato è zero e la bozza tutta quota nuova", () => {
    const t = totaliDaSalClassici([{ numero_sal: 1, stato: "bozza", importo_totale: 5_000 }]);
    expect(t.rendicontato).toBe(0);
    expect(t.inBozza).toBe(5_000);
    expect(t.salEmessi).toBe(0);
  });
});
