import { describe, expect, it } from "vitest";
import { SENZA_CONTO, contoDiUscita, riepilogoPerConto, uscitaNelConto } from "@/lib/orders/contoCostoUscita";
import type { Uscita } from "@/lib/orders/quadroPagamenti";

const uscita = (p: Partial<Uscita>): Uscita => ({
  chiave: "costo:a", categoria: "materiali", controparte: "Fornitore", descrizione: null, riferimento: null, importo: 1000,
  fatture: null, senza_fattura: false, ha_ricevuta: false, pagato: 0, pagato_il: null, residuo: 1000, scadenza: null, stato: "da_pagare" as Uscita["stato"],
  ripartito: false, quota_pct: 100, origine_tipo: "costo", origine_id: "a", contratto: null, maturato_lordo: null, ritenute: null, ...p,
});

describe("conto di costo di un'uscita", () => {
  it("una fattura divisa riga per riga porta i suoi conti sull'uscita, in proporzione", () => {
    // Costo di 41.435,50 diviso su tre conti; alla commessa ne tocca una quota da 1.000.
    const c = contoDiUscita(uscita({ importo: 1000 }), {
      id: "a", category: "materiali",
      ripartizione_categorie: [{ categoria: "materiali", importo: 38465.5 }, { categoria: "noli_attrezzature", importo: 2870 }, { categoria: "materiali_di_consumo", importo: 100 }],
    }, "f1");
    expect(c.letto).toBe(true);
    expect(c.fatturaId).toBe("f1");
    expect(c.parti.map((p) => p.conto)).toEqual(["materiali", "noli_attrezzature", "materiali_di_consumo"]);
    expect(c.parti.reduce((s, p) => s + p.importo, 0)).toBeCloseTo(1000, 2);
  });

  it("senza divisione tutto sta sul conto del costo", () => {
    expect(contoDiUscita(uscita({ importo: 350 }), { id: "a", category: "trasporti", ripartizione_categorie: [] }).parti)
      .toEqual([{ conto: "trasporti", importo: 350 }]);
  });

  it("un costo senza conto non diventa «oneri»: resta da classificare", () => {
    expect(contoDiUscita(uscita({}), { id: "a", category: null }).parti[0].conto).toBe(SENZA_CONTO);
  });

  it("ordine non fatturato e contratto di subappalto: il conto si deduce, e lo si dice", () => {
    const oda = contoDiUscita(uscita({ origine_tipo: "oda", chiave: "oda:p" }));
    expect(oda).toMatchObject({ letto: false, parti: [{ conto: "materiali", importo: 1000 }] });
    expect(contoDiUscita(uscita({ origine_tipo: "subappalto", importo: 0 })).parti[0].conto).toBe("subappalti");
  });

  it("il riepilogo per conto somma al totale delle uscite e il filtro trova anche le parti", () => {
    const a = uscita({ chiave: "costo:a", importo: 1000 });
    const b = uscita({ chiave: "oda:b", origine_tipo: "oda", importo: 500 });
    const conti = {
      "costo:a": contoDiUscita(a, { id: "a", category: "materiali", ripartizione_categorie: [{ categoria: "materiali", importo: 800 }, { categoria: "trasporti", importo: 200 }] }),
      "oda:b": contoDiUscita(b),
    };
    const r = riepilogoPerConto([a, b], conti);
    expect(r).toEqual([{ conto: "materiali", importo: 1300, voci: 2 }, { conto: "trasporti", importo: 200, voci: 1 }]);
    expect(r.reduce((s, x) => s + x.importo, 0)).toBe(1500);
    expect(uscitaNelConto(conti["costo:a"], "trasporti")).toBe(true);
    expect(uscitaNelConto(conti["oda:b"], "trasporti")).toBe(false);
  });
});
