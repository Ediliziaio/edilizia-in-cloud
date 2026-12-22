import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coloriFotovoltaico, contrasto, secondarioDelMarchio } from "../../../supabase/functions/_shared/temaColori";
import { cssDelMarchio } from "../../../supabase/functions/_shared/srHtmlTemplate";

const VERDE = "#2D7D5C", BLU = "#12355B", ROSSO = "#C2410C";

describe("il secondo colore dell'azienda nei documenti Serramenti e Fotovoltaico", () => {
  it("accompagna solo il colore del marchio, mai un modello con una tinta sua", () => {
    expect(secondarioDelMarchio(VERDE, BLU, ROSSO, VERDE)).toBe(ROSSO);
    expect(secondarioDelMarchio(null, BLU, ROSSO, VERDE)).toBe(ROSSO);
    expect(secondarioDelMarchio(BLU.toLowerCase(), BLU, ROSSO, VERDE)).toBe(ROSSO);
    expect(secondarioDelMarchio("#7C3AED", BLU, ROSSO, VERDE)).toBeNull();
    expect(secondarioDelMarchio(VERDE, BLU, null, VERDE)).toBeNull();
    expect(secondarioDelMarchio(VERDE, BLU, "rosso", VERDE)).toBeNull();
  });

  it("Fotovoltaico: l'arancio di serie cede al secondo colore, l'accento scelto no", () => {
    const azienda = { brand_primary_color: BLU, brand_secondary_color: ROSSO };
    expect(coloriFotovoltaico({ colore_primario: "#1E3A5F", colore_accento: "#F97316" }, azienda)).toEqual({ colore_primario: BLU, colore_accento: ROSSO });
    expect(coloriFotovoltaico(null, azienda)).toEqual({ colore_primario: BLU, colore_accento: ROSSO });
    expect(coloriFotovoltaico({ colore_primario: null, colore_accento: "#0EA5E9" }, azienda).colore_accento).toBe("#0EA5E9");
    expect(coloriFotovoltaico({ colore_primario: "#7C3AED", colore_accento: "#F97316" }, azienda)).toEqual({ colore_primario: "#7C3AED", colore_accento: "#F97316" });
  });

  it("Fotovoltaico: senza secondo colore resta tutto com'era", () => {
    expect(coloriFotovoltaico({ colore_primario: "#1E3A5F", colore_accento: "#F97316" }, { brand_primary_color: BLU })).toEqual({ colore_primario: BLU, colore_accento: "#F97316" });
    expect(coloriFotovoltaico({}, null)).toEqual({ colore_primario: null, colore_accento: null });
  });

  it("Fotovoltaico: un secondo colore chiaro si scurisce finché si legge sul bianco", () => {
    const { colore_accento } = coloriFotovoltaico(null, { brand_primary_color: BLU, brand_secondary_color: "#FDE047" });
    expect(contrasto(colore_accento!, "#FFFFFF")).toBeGreaterThanOrEqual(3);
  });

  it("Serramenti online: titoli nel primario, prezzo e filetti nel secondo colore", () => {
    const css = cssDelMarchio(BLU, ROSSO);
    expect(css).toContain(`--sr-green: ${ROSSO}`);
    expect(css).toMatch(new RegExp(`\\.page-title[^{]*\\{ color: ${BLU}`));
    expect(cssDelMarchio(BLU, null)).toBe(cssDelMarchio(BLU));
  });

  it("ogni generatore legge il secondo colore dell'azienda", () => {
    for (const f of ["supabase/functions/fv-genera-pdf/index.ts", "supabase/functions/sr-genera-pdf/index.ts", "src/lib/serramenti/api.ts"]) {
      expect(readFileSync(f, "utf8"), f).toContain("brand_secondary_color");
    }
  });
});
