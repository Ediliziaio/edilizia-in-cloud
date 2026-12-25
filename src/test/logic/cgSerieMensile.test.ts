import { describe, expect, it } from "vitest";
import { costiTotali, nonClassificati, serieRicaviCosti } from "@/lib/controlloGestione/serieMensile";
import type { VoceCE } from "@/hooks/controlloGestione/useCEriclassificato";

const voce = (codice: string, valore: number, tipo: VoceCE["tipo"] = "voce"): VoceCE => ({ codice, label: codice, tipo, valore });

describe("ricavi e costi mese per mese", () => {
  it("conta anche i costi senza una voce: prima la linea restava a zero", () => {
    const serie = serieRicaviCosti([
      { mese: 2, voci: [voce("01", 50), voce("08b", 80)] },
      { mese: 1, voci: [voce("01", 100), voce("08b", 30), voce("06", 10)] },
    ]);
    expect(serie.map((r) => [r.mese, r.costi, r.costiCum, r.ricaviCum])).toEqual([[1, 40, 40, 100], [2, 80, 120, 150]]);
  });
  it("usa i costi del pareggio: proventi e ricavi extra in meno, niente imposte né subtotali", () => {
    expect(costiTotali([voce("03", 100), voce("12", 5), voce("13", 15), voce("14", 7), voce("15", 40), voce("E", 900, "subtot_grasso")])).toBe(87);
  });
  it("somma i costi da classificare dell'anno", () => {
    expect(nonClassificati([{ mese: 1, voci: [voce("08b", 30)] }, { mese: 2, voci: [voce("06", 9)] }, { mese: 3, voci: [voce("08b", 12)] }])).toBe(42);
  });
});
