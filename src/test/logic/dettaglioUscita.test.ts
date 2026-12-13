import { describe, expect, it } from "vitest";
import { avvisiUscita, colonneRipartizione, daClassificare, leggiNoteUscita, noteDaSalvare, righeRipartizione, totaleConIva } from "@/lib/costi/dettaglioUscita";

const ID = "e4369482-b849-4099-b156-fdd0a95778a6";

describe("dettaglio uscita senza fattura", () => {
  it("riconosce l'origine banca e nasconde il segno tecnico", () => {
    expect(leggiNoteUscita(`[BANCA:${ID}]`)).toEqual({ movimentoBancaId: ID, testo: "" });
    expect(leggiNoteUscita(`[BANCA:${ID}] pagata dal titolare`)).toEqual({ movimentoBancaId: ID, testo: "pagata dal titolare" });
    expect(leggiNoteUscita("bollo furgone")).toEqual({ movimentoBancaId: null, testo: "bollo furgone" });
    expect(leggiNoteUscita(null)).toEqual({ movimentoBancaId: null, testo: "" });
  });
  it("correggendo le note il segno di banca resta", () => {
    expect(noteDaSalvare(`[BANCA:${ID}]`, " commissione ")).toBe(`[BANCA:${ID}] commissione`);
    expect(noteDaSalvare(`[BANCA:${ID}] vecchia`, "")).toBe(`[BANCA:${ID}]`);
    expect(noteDaSalvare(null, "  ")).toBeNull();
    expect(noteDaSalvare("x", "nuova")).toBe("nuova");
  });
  it("calcola IVA e totale al centesimo", () => {
    expect(totaleConIva(1.5, 0)).toEqual({ iva: 0, totale: 1.5 });
    expect(totaleConIva(100, 22)).toEqual({ iva: 22, totale: 122 });
    expect(totaleConIva(9.83, 22).totale).toBe(11.99);
  });
  it("«da classificare» è conto vuoto o «altro»", () => {
    expect(daClassificare(null)).toBe(true);
    expect(daClassificare(" Altro ")).toBe(true);
    expect(daClassificare("spese bancarie")).toBe(false);
  });
  it("la ripartizione segue la regola del modulo", () => {
    expect(colonneRipartizione([{ id: "", pct: "100" }])).toEqual({ order_id: null, allocations: null });
    expect(colonneRipartizione([{ id: "o1", pct: "100" }])).toEqual({ order_id: "o1", allocations: null });
    expect(colonneRipartizione([{ id: "o1", pct: "60" }, { id: "o2", pct: "40" }]).allocations).toEqual([{ order_id: "o1", pct: 60 }, { order_id: "o2", pct: 40 }]);
  });
  it("le quote in euro sommano all'importo e il resto è costo generale", () => {
    const r = righeRipartizione([{ id: "o1", pct: "33,33" }, { id: "o2", pct: "33,33" }], 1);
    expect(r.righe.map((x) => x.centesimi)).toEqual([33, 34]);
    expect(r.residuoCentesimi).toBe(33);
    expect(righeRipartizione([{ id: "o1", pct: "100" }], 1.5).righe[0].centesimi).toBe(150);
    expect(righeRipartizione([{ id: "", pct: "100" }], 1.5)).toEqual({ righe: [], residuoCentesimi: 150 });
  });
});

describe("avvisi di coerenza", () => {
  const ok = { amount: 100, isPaid: false, quotePct: 100, pagamenti: { totale: 122, pagato: 0, residuo: 122 } };
  it("nessun avviso se tutto torna", () => expect(avvisiUscita(ok)).toEqual([]));
  it("importo non positivo", () => expect(avvisiUscita({ ...ok, amount: 0 }).map((a) => a.chiave)).toContain("importo"));
  it("quote oltre il 100%, o parziali che restano costo generale", () => {
    expect(avvisiUscita({ ...ok, quotePct: 120 })[0]).toEqual({ chiave: "quoteOltre100", valore: 120 });
    expect(avvisiUscita({ ...ok, quotePct: 60 })[0]).toEqual({ chiave: "quoteGenerale", valore: 40 });
    expect(avvisiUscita({ ...ok, quotePct: 0 })).toEqual([]);
  });
  it("pagamenti incoerenti con lo stato", () => {
    expect(avvisiUscita({ ...ok, pagamenti: { totale: 100, pagato: 130, residuo: 0 } })[0]).toEqual({ chiave: "pagatoOltre", valore: 30 });
    expect(avvisiUscita({ ...ok, isPaid: true })[0].chiave).toBe("pagataConResiduo");
    expect(avvisiUscita({ ...ok, pagamenti: { totale: 100, pagato: 100, residuo: 0 } })[0].chiave).toBe("daPagareSaldata");
  });
});
