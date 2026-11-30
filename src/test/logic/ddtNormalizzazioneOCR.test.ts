import { describe, expect, it } from "vitest";
import { normalizeDdtPayload } from "../../../supabase/functions/_shared/estrazioneDdt";
import { controllaDocumento } from "../../../supabase/functions/_shared/controlliDocumento";

const lettura = (quantita: unknown, confidence: unknown = 0.9) => normalizeDdtPayload({
  intestazione: { numero_ddt: "TEST-1" },
  mittente: { ragione_sociale: "Fornitore di prova" },
  destinatario: { ragione_sociale: "Impresa di prova" },
  righe_merce: [{ descrizione: "Materiale", quantita, unita_misura: " KG " }],
  confidence,
});
const riga = (d: Record<string, unknown>) => (d.righe_merce as Record<string, unknown>[])[0];

describe("normalizzazione delle quantità lette dall’OCR dei DDT", () => {
  it.each([
    ["1.234,56", 1234.56], ["12,5", 12.5], ["1.000", 1000],
    ["12.5", 12.5], [1234.56, 1234.56], [0, 0], ["-2,5", -2.5], ["+2,5", 2.5],
  ])("conserva il valore di %s senza convertirne l’unità", (input, atteso) => {
    expect(riga(lettura(input))).toMatchObject({ quantita: atteso, unita_misura: "kg" });
  });

  it.each([null, undefined, "", "illeggibile", "12 kg", "€ 12", true, Infinity, NaN])(
    "lascia assente una quantità non numerica (%s)", input => {
      expect(riga(lettura(input)).quantita).toBeNull();
    },
  );

  it("non inventa l’unità di misura e non trasforma l’assenza in zero", () => {
    const d = normalizeDdtPayload({ righe_merce: [{ descrizione: "Materiale" }] });
    expect(riga(d)).toMatchObject({ quantita: null, unita_misura: null });
  });

  it.each([0, -2.5])("mantiene da verificare una quantità non positiva (%s)", quantita => {
    const controlli = controllaDocumento("ddt", lettura(quantita));
    expect(controlli.warnings.some(w => w.code === "righe_senza_quantita")).toBe(true);
  });

  it.each([["0,8", 0.8], ["illeggibile", 0.55], [Infinity, 0.55], [2, 1], [-1, 0]])(
    "restituisce una confidenza finita e compresa tra zero e uno (%s)", (input, atteso) => {
      expect(lettura(1, input).confidence).toBe(atteso);
    },
  );
});
