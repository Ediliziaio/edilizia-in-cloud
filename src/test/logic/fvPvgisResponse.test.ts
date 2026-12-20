import { expect, it } from "vitest";
import { parsePvgis } from "../../../supabase/functions/_shared/fvPvgisResponse";

function risposta(ore: number | undefined, mesi = 12) {
  return { outputs: {
    totals: { fixed: { E_y: 1200, "H(i)_y": ore } },
    monthly: { fixed: Array.from({ length: mesi }, () => ({ E_m: 100 })) },
  } };
}
it("distingue irraggiamento lordo e produzione netta", () => {
  expect(parsePvgis(risposta(1550))).toMatchObject({
    ore_sole_annue_equivalenti: 1550, produzione_annua_kwh: 1200,
  });
});
it("rifiuta dati incompleti senza inventare stime", () => {
  expect(() => parsePvgis(risposta(undefined))).toThrow();
  expect(() => parsePvgis(risposta(1500, 11))).toThrow();
  expect(() => parsePvgis({})).toThrow();
});
