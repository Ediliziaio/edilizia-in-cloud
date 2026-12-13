import { describe, expect, it } from "vitest";
import { incassoParzialeDaVerificare } from "@/lib/fatturazione/incassoDaVerificare";

describe("Avviso incasso parziale non attribuito", () => {
  it("riconosce sia gli errori PostgREST sia gli Error", () => {
    const message = "Incasso parziale su più commesse: attribuzione da verificare";
    expect(incassoParzialeDaVerificare({ message, code: "P0001" })).toBe(true);
    expect(incassoParzialeDaVerificare(new Error(message))).toBe(true);
    expect(incassoParzialeDaVerificare(new Error("Incasso su più commesse: attribuzione da verificare"))).toBe(true);
  });
  it("non presenta errori di rete o permessi come imputazioni incomplete", () => {
    expect(incassoParzialeDaVerificare({ message: "Rete non disponibile" })).toBe(false);
    expect(incassoParzialeDaVerificare({ message: "Accesso negato" })).toBe(false);
    expect(incassoParzialeDaVerificare(null)).toBe(false);
  });
});
