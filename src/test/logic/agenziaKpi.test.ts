import { describe, expect, it } from "vitest";
import { costoPer, euroKpi, indiciPercorso, rapporto, scarto, sommaPercorsi, testoPercentuale, volte, type Percorso } from "@/lib/agenzia/kpi";

// Collaudo numerico del master prompt (§11): una sola azienda, coorti mature, importi netti.
const META: Percorso = { spesa: 3000, lead: 150, validi: 120, contattati: 90, qualificati: 60, fissati: 45, svolti: 30, preventivi: 20, ordini: 3, valore: 24000 };
const GOOGLE: Percorso = { spesa: 2000, lead: 50, validi: 45, contattati: 40, qualificati: 32, fissati: 25, svolti: 20, preventivi: 15, ordini: 5, valore: 45000 };

describe("collaudo numerico Meta · Offerta A / Google · Ricerca B", () => {
  const m = indiciPercorso(META), g = indiciPercorso(GOOGLE);
  const { totale, copertura } = sommaPercorsi([META, GOOGLE]);
  const t = indiciPercorso(totale);

  it("i totali sono le somme", () => {
    expect(totale).toMatchObject({ spesa: 5000, lead: 200, validi: 165, contattati: 130, qualificati: 92, fissati: 70, svolti: 50, preventivi: 35, ordini: 8, valore: 69000 });
    expect(copertura.valore).toBe(2);
  });
  it("costo per lead CRM 20 / 40 / 25", () => {
    expect([m.cpl.valore, g.cpl.valore, t.cpl.valore]).toEqual([20, 40, 25]);
  });
  it("costo per appuntamento svolto 100 ovunque", () => {
    expect([m.costoSvolto.valore, g.costoSvolto.valore, t.costoSvolto.valore]).toEqual([100, 100, 100]);
  });
  it("costo per ordine 1.000 / 400 / 625", () => {
    expect([m.costoOrdine.valore, g.costoOrdine.valore, t.costoOrdine.valore]).toEqual([1000, 400, 625]);
  });
  it("conversione lead → cliente 2% / 10% / 4%", () => {
    expect([m.conversione.valore, g.conversione.valore, t.conversione.valore]).toEqual([0.02, 0.1, 0.04]);
  });
  it("ROAS su ordinato 8× / 22,5× / 13,8×", () => {
    expect([volte(m.ritorno), volte(g.ritorno), volte(t.ritorno)]).toEqual(["8×", "22,5×", "13,8×"]);
  });
  it("Google: CPL doppio, stesso costo per svolto, costo per ordine inferiore del 60%", () => {
    expect(scarto(g.cpl, m.cpl)).toBeCloseTo(1);
    expect(scarto(g.costoSvolto, m.costoSvolto)).toBe(0);
    expect(scarto(g.costoOrdine, m.costoOrdine)).toBeCloseTo(-0.6);
  });
  it("chiusura dei preventivi: Meta 3 su 20, Google 5 su 15", () => {
    expect(testoPercentuale(m.chiusuraPreventivi)).toBe("3 su 20 · 15%");
    expect(testoPercentuale(g.chiusuraPreventivi)).toBe("5 su 15 · 33%");
  });
  it("il totale divide le somme, non fa la media dei tassi", () => {
    // media semplice sarebbe (2% + 10%) / 2 = 6%: sbagliata
    expect(t.conversione.valore).toBe(0.04);
  });
});

describe("n.d. e zeri veri", () => {
  it("base zero → n.d. col motivo", () => {
    expect(testoPercentuale(rapporto(0, 0))).toBe("n.d. · base zero");
  });
  it("numeratore zero su base positiva → zero vero", () => {
    expect(testoPercentuale(rapporto(0, 40))).toBe("0 su 40 · 0%");
  });
  it("spesa zero non fa lead gratis", () => {
    expect(euroKpi(costoPer(0, 12))).toBe("n.d. · nessuna spesa registrata");
  });
  it("dato sconosciuto non diventa zero", () => {
    expect(costoPer(null, 12).motivo).toBe("dato_mancante");
  });
  it("un campo che una riga non dà rende il totale non noto, con la copertura", () => {
    const { totale, copertura } = sommaPercorsi([META, { ...GOOGLE, valore: null }]);
    expect(totale.valore).toBeNull();
    expect(copertura.valore).toBe(1);
    expect(indiciPercorso(totale).ritorno.motivo).toBe("dato_mancante");
  });
});
