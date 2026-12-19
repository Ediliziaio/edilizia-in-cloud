import { describe, expect, it } from "vitest";
import { leggiCampoAtteso, valoreDaCampoAtteso } from "../../../supabase/functions/_shared/botCampoAtteso.ts";

describe("valoreDaCampoAtteso", () => {
  it("legge un numero da una frase libera", () => {
    expect(valoreDaCampoAtteso("12 metri quadri", "number")).toBe(12);
    expect(valoreDaCampoAtteso("Metri quadri lavorati oggi: 12", "number")).toBe(12);
    expect(valoreDaCampoAtteso("12,5", "number")).toBe(12.5);
  });

  it("non indovina un numero se non c'è", () => {
    expect(valoreDaCampoAtteso("non lo so", "number")).toBeUndefined();
    expect(valoreDaCampoAtteso("boh", "number")).toBeUndefined();
  });

  it("riconosce l'annullo per qualunque tipo", () => {
    expect(valoreDaCampoAtteso("annulla", "number")).toBeUndefined();
    expect(valoreDaCampoAtteso("lascia stare", "text")).toBeUndefined();
    expect(valoreDaCampoAtteso("", "text")).toBeUndefined();
  });

  it("legge sì/no per i booleani", () => {
    expect(valoreDaCampoAtteso("sì", "boolean")).toBe(true);
    expect(valoreDaCampoAtteso("No.", "boolean")).toBe(false);
    expect(valoreDaCampoAtteso("forse", "boolean")).toBeUndefined();
  });

  it("riconosce un'opzione della tendina anche dentro una frase", () => {
    expect(valoreDaCampoAtteso("direi legno", "select", ["Legno", "Alluminio"])).toBe("Legno");
    expect(valoreDaCampoAtteso("pvc", "select", ["Legno", "Alluminio"])).toBeUndefined();
  });

  it("per il testo libero prende il messaggio intero", () => {
    expect(valoreDaCampoAtteso("  Rifacimento tetto  ", "text")).toBe("Rifacimento tetto");
  });
});

describe("leggiCampoAtteso", () => {
  const base = { azione: "crea_rapportino", chiave: "demo_mq_posati", tipo: "number", parametri: { order_id: "x" } };

  it("legge uno stato valido e recente", () => {
    const stato = leggiCampoAtteso({ bot_campo_atteso: { ...base, chiesta_il: new Date().toISOString() } }, new Date());
    expect(stato?.chiave).toBe("demo_mq_posati");
  });

  it("ignora uno stato scaduto", () => {
    const vecchio = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const stato = leggiCampoAtteso({ bot_campo_atteso: { ...base, chiesta_il: vecchio } }, new Date());
    expect(stato).toBeNull();
  });

  it("ignora uno stato malformato", () => {
    expect(leggiCampoAtteso({ bot_campo_atteso: { chiesta_il: new Date().toISOString() } }, new Date())).toBeNull();
    expect(leggiCampoAtteso(null, new Date())).toBeNull();
    expect(leggiCampoAtteso({}, new Date())).toBeNull();
  });
});
