import { describe, expect, it } from "vitest";
import { ambitoKit, etichettaAmbitoKit, kitValePer } from "@/lib/listino/ambitoKit";

describe("Kit: dove si usano", () => {
  it("i kit nati prima (settore dell'azienda, vuoto) valgono per tutti i preventivi", () => {
    for (const v of [null, undefined, "", "serramentista", "generico", "qualcosa"]) expect(ambitoKit(v)).toBe("generico");
    expect(etichettaAmbitoKit("serramentista")).toBe("Tutti i preventivi");
  });
  it("un kit dei bagni si propone nei bagni e non nelle ristrutturazioni; uno per tutti ovunque", () => {
    expect(kitValePer("bagni", "bagni")).toBe(true);
    expect(kitValePer("bagni", "ristrutturazione")).toBe(false);
    expect(kitValePer("generico", "tetti")).toBe(true);
    expect(kitValePer("fotovoltaico", "preventivo")).toBe(false);
  });
});
