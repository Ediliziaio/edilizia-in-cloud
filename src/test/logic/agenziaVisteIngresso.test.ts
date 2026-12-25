import { beforeEach, describe, expect, it } from "vitest";
import { inVista, leggiVista, type PerVista } from "@/lib/agenzia/viste";
import { dimenticaIngresso, leggiIngresso, segnaIngresso } from "@/lib/agenzia/ingresso";

const c = (p: Partial<PerVista> = {}): PerVista => ({ lead: 40, lead_prec: 40, appuntamenti: 0, vendite: 0, trattative_aperte: 0, daVerificare: [], scheda: null, ix: { spesa: 0 }, ...p });

describe("viste della panoramica", () => {
  it("da seguire = almeno una segnalazione", () => {
    expect(inVista(c(), "da_seguire")).toBe(false);
    expect(inVista(c({ daVerificare: [{ tipo: "operativo" }] }), "da_seguire")).toBe(true);
  });
  it("budget = budget concordato o spesa", () => {
    expect(inVista(c({ scheda: { budget: 1500 } }), "budget")).toBe(true);
    expect(inVista(c({ ix: { spesa: 10 } }), "budget")).toBe(true);
    expect(inVista(c(), "budget")).toBe(false);
  });
  it("dati incompleti = problema di dati o troppo pochi dati", () => {
    expect(inVista(c({ daVerificare: [{ tipo: "dati" }] }), "dati_incompleti")).toBe(true);
    expect(inVista(c({ lead: 2, lead_prec: 3 }), "dati_incompleti")).toBe(true);
    expect(inVista(c({ daVerificare: [{ tipo: "rendimento" }] }), "dati_incompleti")).toBe(false);
  });
  it("una vista sconosciuta torna a tutti", () => {
    expect(leggiVista("qualsiasi")).toBe("");
  });
});

describe("ingresso nel cliente dall'area agenzia", () => {
  beforeEach(() => dimenticaIngresso());
  it("ricorda cliente, operatore e la pagina da cui si veniva", () => {
    segnaIngresso({ companyId: "c1", cliente: "Bagni Modello", operatore: "Giulia", ritorno: "/agenzia?periodo=mese&vista=budget" });
    expect(leggiIngresso()).toEqual({ companyId: "c1", cliente: "Bagni Modello", operatore: "Giulia", ritorno: "/agenzia?periodo=mese&vista=budget" });
  });
  it("il ritorno non porta mai fuori dall'area agenzia", () => {
    sessionStorage.setItem("agenzia_ingresso", JSON.stringify({ companyId: "c1", ritorno: "https://altro.example" }));
    expect(leggiIngresso()).toBeNull();
  });
});
