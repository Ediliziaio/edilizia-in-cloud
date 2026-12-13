import { expect, it } from "vitest";
import { scenarioCantiere } from "@/lib/controlloGestione/scenarioCantiere";

it("tre cantieri, ipotesi disgiunte, margine negativo e proiezione assente", () => {
  const base = Object.freeze({ preventivo: 1200, consuntivo: 700, costo_atteso: 1050, dati_economici_completi: true });
  expect(scenarioCantiere(base,"150,01","49.99")).toEqual({ aFinire: 200, finale: 900, margine: 300, scostamentoCosto: -150 });
  expect(scenarioCantiere({...base, consuntivo: 1200},"0","0,01")?.margine).toBe(-0.01);
  expect(scenarioCantiere({...base, costo_atteso: null},"200","0")?.scostamentoCosto).toBeNull();
  for (const valore of ["", "1.200", "100x", "-4", "1e5"]) expect(scenarioCantiere(base,valore,"0")).toBeNull();
  expect(scenarioCantiere({...base, dati_economici_completi:false},"0","0")).toBeNull();
});
