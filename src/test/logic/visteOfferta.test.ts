import { describe, expect, it } from "vitest";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import {
  leggiVista,
  vistaConsigliata,
} from "@/lib/moduli-vendita/visteOfferta";
import { riepilogoFornitura } from "@/lib/serramenti/riepilogoFornitura";
describe("Viste delle offerte", () => {
  it("assegna una famiglia a ogni modello compatibile", () => {
    const famiglie = new Set();
    for (const a of SALES_AREAS)
      for (const m of a.interventions) {
        const v = vistaConsigliata(a.sourceModule, m.id);
        expect(v === "classico", m.id).toBe(
          ["serramenti", "fotovoltaico"].includes(a.id),
        );
        famiglie.add(v);
      }
    expect(famiglie.size).toBe(9);
  });
  it("mantiene i modelli protetti e ignora chiavi invalide", () => {
    const b = {
      studio_vista: "tecnico",
      modulo_intervento: "finestre",
      studio_presentazione: "premium",
    };
    expect(leggiVista("serramenti", b)).toMatchObject({
      vista: "classico",
      presentazione: "commerciale",
    });
    expect(
      leggiVista("bagni", {
        ...b,
        modulo_intervento: "completo",
        studio_vista: "constructor",
      }).vista,
    ).toBe("interni");
    expect(
      leggiVista("bagni", {
        ...b,
        modulo_intervento: "completo",
        studio_vista: "classico",
      }).vista,
    ).toBe("classico");
  });
  it("limita campioni e colori", () => {
    const v = leggiVista("bagni", {
      modulo_intervento: "completo",
      studio_finiture: [{ nome: "Gres", colore: "red" }, null, {}, {}],
    });
    expect(v.campioni).toHaveLength(3);
    expect(v.campioni[0]).toEqual({ nome: "Gres", colore: "#b7afa2" });
  });
  it("conta i pezzi e conserva testi personalizzati", () => {
    const r = { quantita: 2, posa_esclusa: true };
    expect(riepilogoFornitura([r, {}]).nota).toContain("2 pezzi su 3");
    expect(
      riepilogoFornitura([r]).applicabile("Posa e sigillature previste"),
    ).toBe(false);
    expect(riepilogoFornitura([r]).applicabile("Posa a cura del cliente")).toBe(
      true,
    );
    expect(riepilogoFornitura([]).nota).toBe("");
  });
});
