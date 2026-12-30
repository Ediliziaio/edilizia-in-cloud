import { describe, expect, it, vi } from "vitest";
import { corrisponde, servizi } from "@/modules/servizi/catalogoDati";
import { serviziDisponibili } from "@/modules/servizi/accesso";

describe("Servizi per l’impresa", () => {
  it("mantiene identificativi unici e lascia le gare nel modulo dedicato", () => {
    expect(new Set(servizi.map((s) => s.id)).size).toBe(servizi.length);
    expect(servizi.some((s) => corrisponde(s, "gare"))).toBe(false);
    expect(servizi.every((s) => s.opzioni.length > 0)).toBe(true);
  });
  it.each([
    ["ponteggi", 2],
    ["fiscalita", 1],
    ["ENEA", 1],
    ["avvocato", 1],
    ["numeri margini", 1],
  ])("trova %s", (termine, totale) => {
    expect(servizi.filter((s) => corrisponde(s, termine))).toHaveLength(totale);
  });
  it("limita l’anteprima agli amministratori fuori dallo studio", () => {
    expect(serviziDisponibili(true, false)).toBe(true);
    expect(serviziDisponibili(false, false)).toBe(false);
    expect(serviziDisponibili(true, true)).toBe(false);
    try {
      vi.stubEnv("DEV", false);
      expect(serviziDisponibili(true, false)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

import { importo, iniziale, prezzo } from "@/modules/servizi/modello";
describe("Listino servizi", () => {
  const s = { ...iniziale().schede[0], opzioni: ["A", "B"] };
  it("distingue gratuità, preventivo e prezzo mensile", () => {
    expect(prezzo(s)).toBe("Su preventivo");
    expect(prezzo({ ...s, centesimi: 0 })).toBe("Gratuito");
    expect(prezzo({ ...s, centesimi: 1500, mensile: true })).toContain(
      "/ mese",
    );
  });
  it("applica lo sconto alla variante e arrotonda al centesimo", () => {
    const v = { ...s, centesimi: 1000, prezzi: { A: 105 }, sconto: 10 };
    expect(prezzo(v)).toBe("Prezzi per opzione");
    expect(importo(v, "A")).toBe(95);
    expect(importo(v, "B")).toBe(900);
  });
});

import { posizione } from "@/modules/servizi/posizioni";
describe("Pulsanti dei servizi", () => {
  it.each([
    ["/azienda/documenti", "", "documenti"],
    ["/azienda/documenti", "?tipo=preventivo", "preventivi"],
    ["/azienda/committenti/123/contratto/456", "", "contratti"],
    ["/azienda/impostazioni/contratti-e-condizioni", "", "contratti"],
    ["/azienda/impostazioni/fornitori", "", "fornitori"],
    ["/azienda/controllo-gestione/report", "", "gestione"],
    ["/azienda/servizi", "", undefined],
    ["/azienda/marketing/email", "", undefined],
  ])("pagina %s %s", (path, query, expected) => {
    expect(posizione(path, query)).toBe(expected);
  });
});

import { consegne } from "@/modules/servizi/consegne";
import type { Richiesta } from "@/modules/servizi/modello";
describe("Archivio dei documenti consegnati", () => {
  const r = {
    id: "ab12cd34-test",
    voce: "Visura",
    servizio: "visure",
    risposte: { "Partita IVA": "12485671007" },
    eventi: [
      { id: 2, tipo: "consegna", documento: "a", file: "prima.pdf" },
      { id: 3, tipo: "consegna", documento: "b", file: "seconda.pdf" },
      {
        id: 4,
        tipo: "consegna",
        documento: "c",
        file: "privato.pdf",
        interno: true,
      },
      { id: 5, tipo: "Documento", documento: "d", file: "allegato.pdf" },
    ],
  } as unknown as Richiesta;
  it("ordina le sole consegne visibili e cerca anche per P. IVA", () => {
    expect(consegne([r], "12485671007").map((x) => x.e.documento)).toEqual([
      "b",
      "a",
    ]);
    expect(consegne([r], "#AB12CD34")).toHaveLength(2);
    expect(consegne([r], "PRIMA.pdf")).toHaveLength(1);
    expect(consegne([r], "", "enea")).toHaveLength(0);
  });
});
