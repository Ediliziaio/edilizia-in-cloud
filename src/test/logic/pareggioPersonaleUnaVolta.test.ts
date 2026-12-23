/**
 * Punto di pareggio: ogni euro di personale pesa una volta sola (21/12/2026).
 *
 * Il margine % delle commesse è già al netto delle ore interne dei rapportini
 * (order_employees, dentro costo_manodopera). Poi i costi fissi sommavano gli
 * stipendi di TUTTI i dipendenti attivi, e in più i costi fissi di categoria
 * stipendi/personale: gli operai pesavano due (o tre) volte, il pareggio e il
 * margine di sicurezza erano gonfiati.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { costiFissiPareggio, eCategoriaPersonale, manodoperaInternaMensile } from "@/lib/kpi/costiFissiPareggio";

const leggi = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("costi fissi del pareggio senza doppi conteggi del personale", () => {
  // Azienda tipo: 3 operai a 3.000 €/mese (9.000), affitto 2.000, una voce
  // «Stipendi» di 9.000 registrata anche nei costi fissi, e 6.000 €/mese di ore
  // interne già caricate sulle commesse dai rapportini.
  const parti = [
    { categoria: "Affitto", importo: 2000 },
    { categoria: "Stipendi", importo: 9000 },
  ];

  it("gli stipendi dell'anagrafica sostituiscono le voci di personale e perdono la quota già nelle commesse", () => {
    const r = costiFissiPareggio({ parti, stipendiAnagrafica: 9000, manodoperaInternaMensile: 6000 });
    // Prima: 2.000 + 9.000 (voce Stipendi) + 9.000 (anagrafica) = 20.000.
    expect(r.totale).toBe(2000 + 3000);
    expect(r.personaleResiduo).toBe(3000);
    expect(r.quotaNelleCommesse).toBe(6000);
    expect(r.vociPersonaleEscluse).toBe(9000);
    expect(r.fixedCosts).toEqual([{ category: "Affitto", amount: 2000 }]);
  });

  it("non scende sotto zero se i rapportini valgono più degli stipendi", () => {
    const r = costiFissiPareggio({ parti, stipendiAnagrafica: 9000, manodoperaInternaMensile: 15_000 });
    expect(r.personaleResiduo).toBe(0);
    expect(r.quotaNelleCommesse).toBe(9000);
    expect(r.totale).toBe(2000);
  });

  it("senza anagrafica le voci di personale restano, ma perdono anch'esse la quota delle commesse", () => {
    const r = costiFissiPareggio({ parti, stipendiAnagrafica: 0, manodoperaInternaMensile: 6000 });
    expect(r.vociPersonaleEscluse).toBe(0);
    expect(r.fixedCosts).toEqual([{ category: "Affitto", amount: 2000 }]);
    expect(r.personaleLordo).toBe(9000);
    expect(r.personaleResiduo).toBe(3000);
    expect(r.totale).toBe(5000);
  });

  it("senza rapportini sulle commesse il conto è quello di prima, meno il doppione della voce Stipendi", () => {
    const r = costiFissiPareggio({ parti, stipendiAnagrafica: 9000, manodoperaInternaMensile: 0 });
    expect(r.totale).toBe(11_000);
  });

  it("riconosce le categorie di personale", () => {
    for (const c of ["Stipendi", "stipendi operai", "Personale", "Salari", "INPS", "Contributi", "TFR", "Buste paga", "F24 dipendenti", "Cedolini"]) {
      expect(eCategoriaPersonale(c), c).toBe(true);
    }
    for (const c of ["Affitto", "Utenze", "Assicurazioni", "Subappalti", null, ""]) {
      expect(eCategoriaPersonale(c), String(c)).toBe(false);
    }
  });

  it("useMarginData passa da qui e toglie solo le ore interne, non le squadre esterne", () => {
    const hook = leggi("src/hooks/useMarginData.ts");
    expect(hook).toContain("costiFissiPareggio(");
    expect(hook).toContain("order_external_teams");
    expect(hook).not.toMatch(/totalFixedCostsFromCosts \+ salariesMonthly/);
  });
});

describe("ore interne: stessa finestra del venduto, mai un numero provvisorio", () => {
  const oggi = new Date("2026-12-23T12:00:00");
  const righe = [
    { id: "a", costo_manodopera: 30_000, costo_squadre_esterne: 6_000 },
    { id: "b", costo_manodopera: 0 },
  ];

  it("storico importato in un giorno: con le date di vendita le ore si spalmano su 12 mesi", () => {
    const date = new Map([["a", "2026-06-15"], ["b", "2025-03-01"]]);
    expect(manodoperaInternaMensile(righe, date, oggi)).toBeCloseTo(24_000 / 12, 6);
  });

  it("senza le date (non ancora lette o fallite) non c'è un numero: null", () => {
    expect(manodoperaInternaMensile(righe, undefined, oggi)).toBeNull();
  });

  it("senza ore interne non servono le date: zero", () => {
    expect(manodoperaInternaMensile([{ id: "b", costo_manodopera: 0 }], undefined, oggi)).toBe(0);
    // solo squadre esterne: non sono stipendi
    expect(manodoperaInternaMensile([{ id: "c", costo_manodopera: 5_000, costo_squadre_esterne: 5_000 }], undefined, oggi)).toBe(0);
  });

  it("una commessa assente dalle date (interna, esclusa) non toglie ore", () => {
    const date = new Map([["b", "2025-03-01"]]);
    expect(manodoperaInternaMensile(righe, date, oggi)).toBe(0);
  });
});
