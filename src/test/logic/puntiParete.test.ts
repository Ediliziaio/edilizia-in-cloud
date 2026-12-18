import { describe, expect, it } from "vitest";
import { descriviPuntoParete, leggiPuntiParete, nuovoPuntoParete } from "@/lib/surveys/puntiParete";
import { formatSurveyValue, hasSurveyValue } from "@/lib/surveys/report";
import type { FieldDefinition } from "@/types/surveys";

const campo: FieldDefinition = {
  key: "punti_elettrici", label: "Prese e interruttori", type: "wall_points",
  options: [{ value: "presa", label: "Presa" }, { value: "interruttore", label: "Interruttore" }],
};

describe("punti su parete", () => {
  it("legge solo i punti leggibili e non lancia mai", () => {
    expect(leggiPuntiParete(undefined)).toEqual([]);
    expect(leggiPuntiParete("presa")).toEqual([]);
    expect(leggiPuntiParete([null, 3, [], {}, { tipo: "" }, { tipo: "presa", parete: "Z", distanza: -4, altezza: "110", stato: "boh" }])).toEqual([
      { tipo: "presa", parete: null, distanza: null, altezza: null, stato: "esistente" },
    ]);
    expect(leggiPuntiParete([{ tipo: "presa", parete: "B", distanza: 35, altezza: 110, stato: "nuovo", altro: 1 }])).toEqual([
      { tipo: "presa", parete: "B", distanza: 35, altezza: 110, stato: "nuovo" },
    ]);
  });

  it("un punto nuovo parte esistente e senza misure", () => {
    expect(nuovoPuntoParete("presa")).toEqual({ tipo: "presa", parete: null, distanza: null, altezza: null, stato: "esistente" });
  });

  it("si descrive in una riga, col nome della scelta", () => {
    expect(descriviPuntoParete(campo, { tipo: "presa", parete: "A", distanza: 35, altezza: 110.5, stato: "nuovo" }))
      .toBe("Presa · Parete A · 35 cm da sinistra · h 110,5 cm · Nuovo");
    expect(descriviPuntoParete(campo, { tipo: "interruttore", parete: "pavimento", distanza: null, altezza: null, stato: "esistente" }))
      .toBe("Interruttore · Pavimento");
    expect(descriviPuntoParete(campo, { tipo: "tolto_dal_modello", parete: null, distanza: null, altezza: 20, stato: "da_spostare" }))
      .toBe("tolto_dal_modello · h 20 cm · Da spostare");
  });

  it("nel riepilogo e nel PDF esce l'elenco, non le chiavi", () => {
    const valore = [
      { tipo: "presa", parete: "A", distanza: 35, altezza: 110, stato: "esistente" },
      { tipo: "interruttore", parete: "A", distanza: 20, altezza: 100, stato: "da_spostare" },
    ];
    expect(formatSurveyValue(campo, valore)).toBe(
      "Presa · Parete A · 35 cm da sinistra · h 110 cm; Interruttore · Parete A · 20 cm da sinistra · h 100 cm · Da spostare",
    );
    expect(hasSurveyValue([])).toBe(false);
    expect(formatSurveyValue(campo, [])).toBe("Non indicato");
  });
});
