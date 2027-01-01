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
  it("limita i servizi agli amministratori fuori dallo studio", () => {
    expect(serviziDisponibili(true, false)).toBe(true);
    expect(serviziDisponibili(false, false)).toBe(false);
    expect(serviziDisponibili(true, true)).toBe(false);
    try {
      vi.stubEnv("DEV", false);
      expect(serviziDisponibili(true, false)).toBe(true);
      expect(serviziDisponibili(false, false)).toBe(false);
      expect(serviziDisponibili(true, true)).toBe(false);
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

import { posizione, collegamento } from "@/modules/servizi/posizioni";
describe("Pulsanti dei servizi", () => {
  it.each([
    ["/azienda/marketing/preventivi", "", "preventivi"],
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

describe("Prezzi consigliati per il laboratorio", () => {
  const { schede, partner } = iniziale();
  it("applica il costo di Pratica Rapida a tutti gli interventi ENEA", () => {
    const s = schede.find((s) => s.id === "enea")!;
    expect(partner.find((p) => p.id === s.partnerId)?.nome).toBe(
      "Pratica Rapida",
    );
    expect(s.costo).toBe(6000);
    for (const voce of s.opzioni) expect(importo(s, voce)).toBe(s.costo);
  });
  it("separa i prezzi dei documenti e della verifica IBAN", () => {
    const s = schede.find((s) => s.id === "visure")!;
    expect(Object.fromEntries(s.opzioni.map((v) => [v, importo(s, v)]))).toEqual({
      "Visura camerale ordinaria": 990,
      "Visura camerale storica": 1290,
      "Visura catastale": 690,
      "Elaborato planimetrico": 1090,
      "Bilancio aziendale": 1090,
      "Certificato camerale": 2290,
      "Ispezione ipotecaria": 1990,
    });
    expect(
      importo(
        schede.find((s) => s.id === "rischio")!,
        "Verifica IBAN e intestatario",
      ),
    ).toBe(190);
  });
});

it("risolve la pagina e codifica i dati scelti dal Super Admin", () => {
  expect(posizione("/azienda/marketing/opportunita", "")).toBe("opportunita");
  expect(posizione("/azienda/tesoreria", "")).toBe("tesoreria");
  expect(posizione("/azienda/ordini", "")).toBe("cantieri");
  const link = collegamento({
    servizio: "enea",
    voce: "Serramenti & infissi",
    titolo: "Pratica personalizzata",
  });
  expect(link.titolo).toBe("Pratica personalizzata");
  expect(link.url).toBe(
    "/azienda/servizi?vista=catalogo&servizio=enea&voce=Serramenti+%26+infissi",
  );
  expect(
    collegamento({ servizio: "marketing", voce: null, titolo: "Campagne" }).url,
  ).not.toContain("voce=");
  expect(servizi.find((s) => s.id === "invii")?.opzioni.join(" ")).not.toMatch(
    /firma|IBAN/i,
  );
});
