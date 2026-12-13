import { describe, expect, it } from "vitest";
import { articoloSimile, propostaConferma, riepilogoProposta, rigaNonMerce, type ArticoloProponibile, type RigaDaProporre } from "@/lib/ddt/propostaConferma";

const riga = (id: string, descrizione: string, extra: Partial<RigaDaProporre> = {}): RigaDaProporre => ({
  id, descrizione, codice_articolo: null, unita_misura: "pz", quantita: 1, ...extra,
});

describe("rigaNonMerce, sui testi veri delle bolle", () => {
  it.each([
    ["Bancale Ytong a rendere se reso - accredito €/cad 3,00 + iva", "bancale"],
    ["PEDANA EUR EPAL A RENDERE", "bancale"],
    ["BANCALE FASSA BORTOLO Cod.Ors: 107,9020", "bancale"],
    ["SERVIZIO POMPA PICCOLA", "servizio"],
    ["Spese di Trasporto", "servizio"],
    ["POMPAGGIO POMPA BRACCIO FINO 32 MT", "servizio"],
    ["Manodopera e posa in opera", "servizio"],
  ])("«%s» è %s", (testo, atteso) => expect(rigaNonMerce(testo)).toBe(atteso));

  it.each([
    "Calcestruzzo Bmix - sacco 25kg (bancale in legno a rendere- 60 pz/b.le)",
    "GrigoKoll Max S1 grigio - 25kg b.le 54 pz - bancale grigolin a rendere",
    "Bancale Betonroad grigio - sacco da 20kg bancale Epal da 30 sacchi",
    "A0727972 FUGABELLA COLOR 4X3 KG",
    "POROTON P800 30X25X19",
  ])("«%s» è merce", (testo) => expect(rigaNonMerce(testo)).toBeNull());
});

describe("propostaConferma", () => {
  const commessa: ArticoloProponibile[] = [
    { id: "oi-fuga", name: "FUGABELLA COLOR 4X3 KG", unita_misura: "kg", codice: "A0727972", order_id: "C1" },
    { id: "oi-poroton", name: "POROTON P800 30X25X19", unita_misura: "pz", codice: null, order_id: "C1" },
    { id: "oi-senza-unita", name: "COLLA", unita_misura: null, codice: null, order_id: "C1" },
    { id: "oi-altra-commessa", name: "CEMENTO", unita_misura: "pz", codice: null, order_id: "C2" },
  ];
  const stock: ArticoloProponibile[] = [
    { id: "ws-cemento", name: "CEMENTO", unita_misura: "pz", codice: "CEM", warehouse_id: "W1" },
  ];
  const proponi = (righe: RigaDaProporre[], dest: "cantiere" | "magazzino" = "cantiere") =>
    propostaConferma({
      righe,
      destinazione: () => dest,
      luogo: () => (dest === "cantiere" ? "C1" : "W1"),
      articoliCommessa: commessa,
      articoliStock: stock,
    });

  it("per codice, anche se la descrizione è diversa", () => {
    const p = proponi([riga("r", "fugabella colore", { codice_articolo: "a0727972", unita_misura: "KG" })]);
    expect(p.r).toEqual({ articolo: "oi-fuga", motivo: "articolo" });
  });

  it("per nome esatto e stessa unità", () => {
    expect(proponi([riga("r", "poroton p800 30x25x19", { unita_misura: "nr" })]).r).toEqual({ articolo: "oi-poroton", motivo: "articolo" });
  });

  it("codice diverso dall'articolo trovato per nome: articolo nuovo, non quello", () => {
    const p = proponi([riga("r", "FUGABELLA COLOR 4X3 KG", { codice_articolo: "ALTRO", unita_misura: "kg" })]);
    expect(p.r).toEqual({ articolo: "__nuovo__", motivo: "nuovo" });
  });

  it("unità diversa o articolo senza unità: decide la persona, niente doppione", () => {
    const p = proponi([riga("a", "POROTON P800 30X25X19", { unita_misura: "mq" }), riga("b", "COLLA")]);
    expect(p.a).toEqual({ motivo: "unita_diversa" });
    expect(p.b).toEqual({ motivo: "unita_articolo" });
  });

  it("solo gli articoli della commessa (o del magazzino) della riga", () => {
    expect(proponi([riga("r", "CEMENTO")]).r.motivo).toBe("nuovo");
    expect(proponi([riga("r", "CEMENTO", { codice_articolo: "CEM" })], "magazzino").r).toEqual({ articolo: "ws-cemento", motivo: "articolo" });
  });

  it("due righe nuove uguali: nuovo solo la prima, niente articolo doppio", () => {
    const p = proponi([riga("a", "Mattone pieno"), riga("b", "MATTONE  PIENO", { unita_misura: "nr" }), riga("c", "Mattone pieno", { unita_misura: "kg" })], "magazzino");
    expect(p.a).toEqual({ articolo: "__nuovo__", motivo: "nuovo" });
    expect(p.b).toEqual({ motivo: "nuovo_ripetuto" });
    expect(p.c).toEqual({ articolo: "__nuovo__", motivo: "nuovo" });
    expect(riepilogoProposta(p).ripetute).toBe(1);
  });

  it("servizi e bancali senza articolo; righe già legate non si toccano", () => {
    const p = proponi([
      riga("s", "Spese di Trasporto"),
      riga("b", "Bancale colacem a rendere"),
      riga("o", "POROTON P800 30X25X19", { purchase_order_item_id: "poi" }),
      riga("g", "POROTON P800 30X25X19", { order_item_id: "oi-poroton" }),
    ]);
    expect(p.s).toEqual({ tipo: "servizio", motivo: "servizio" });
    expect(p.b).toEqual({ tipo: "servizio", motivo: "bancale" });
    expect(p.o).toBeUndefined();
    expect(p.g).toBeUndefined();
    expect(riepilogoProposta(p)).toEqual({ abbinate: 0, nuove: 0, servizi: 2, daGuardare: 0, ripetute: 0, simili: 0 });
  });
});

describe("carico al salvataggio", () => {
  it("il bancale a rendere non entra in giacenza", async () => {
    const { preparaCarico } = await import("@/lib/ddt/caricoAlSalvataggio");
    const { escluse } = preparaCarico({
      righe: [{ id: "b", descrizione: "Bancale Ytong a rendere", codice_articolo: null, quantita: 2, unita_misura: "pz" }],
      warehouseId: "W1", odaSullaBolla: false, giaConsegnate: new Set(),
      articoli: [{ id: "a", name: "Bancale Ytong a rendere", internal_code: null, barcode: null, unita_misura: "pz" }],
    });
    expect(escluse).toEqual([{ riga_id: "b", descrizione: "Bancale Ytong a rendere", motivo: "bancale o vuoto a rendere" }]);
  });
});

describe("articoloSimile: il nome quasi uguale non diventa un doppione (07/12/2026)", () => {
  const stock: ArticoloProponibile[] = [
    { id: "ws-mattoni", name: "Mattoni forati", unita_misura: "pz", codice: null, warehouse_id: "W1" },
    { id: "ws-cemento", name: "Cemento 32.5 sacco 25kg", unita_misura: "sacchi", codice: "CEM32", warehouse_id: "W1" },
    { id: "ws-tubo", name: "Tubo", unita_misura: "pz", codice: null, warehouse_id: "W1" },
  ];
  const proponi = (righe: RigaDaProporre[]) =>
    propostaConferma({ righe, destinazione: () => "magazzino", luogo: () => "W1", articoliCommessa: [], articoliStock: stock });

  it("«Mattoni forati 12cm» indica «Mattoni forati», non propone un articolo nuovo", () => {
    expect(proponi([riga("r1", "Mattoni forati 12cm")]).r1).toEqual({ motivo: "simile", simile: "ws-mattoni" });
  });
  it("«Cemento 32,5 - sacco 25 kg» trova il cemento: virgola, trattino e spazio non contano", () => {
    expect(articoloSimile({ descrizione: "Cemento 32,5 - sacco 25 kg", unita_misura: "sacchi" }, stock)?.id).toBe("ws-cemento");
  });
  it("con un'unità diversa non è simile", () => {
    expect(articoloSimile({ descrizione: "Mattoni forati 12cm", unita_misura: "mq" }, stock)).toBeNull();
  });
  it("una parola sola non basta: «Tubo PVC 100» non è «Tubo»", () => {
    expect(articoloSimile({ descrizione: "Tubo PVC 100", unita_misura: "pz" }, stock)).toBeNull();
  });
  it("due simili alla pari: nessuno, decide la persona", () => {
    const due = [...stock, { id: "ws-mattoni-2", name: "Forati mattoni", unita_misura: "pz", codice: null, warehouse_id: "W1" }];
    expect(articoloSimile({ descrizione: "Mattoni forati 12cm", unita_misura: "pz" }, due)).toBeNull();
  });
  it("il riepilogo li conta a parte", () => {
    expect(riepilogoProposta(proponi([riga("r1", "Mattoni forati 12cm")])).simili).toBe(1);
  });
});
