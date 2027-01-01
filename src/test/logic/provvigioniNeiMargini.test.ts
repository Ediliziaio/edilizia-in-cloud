import { describe, expect, it } from "vitest";
import { senzaCompensiDoppi, type CompensoConfrontabile } from "@/lib/orders/compensiDoppi";
import { margineAffidabile } from "@/lib/marginalita/fasceMargine";
import { datiMancanti, margineFineLavori } from "@/lib/marginalita/statoLavoro";
import { directMarginSummary, margineCantieriAFine } from "@/lib/orders/summaryIndicators";
import { orderMarginKind } from "@/lib/orders/listScope";
import { marginiCantieri } from "@/lib/cruscotto/marginiCantieri";

const soloProvvigione = { preventivo_totale: 54368.24, consuntivo: 1631.05, costo_provvigioni: 1631.05 };

describe("una commessa con la sola provvigione non ha un margine", () => {
  it("resta «dati incompleti» in Marginalità, in Commesse e nel cruscotto", () => {
    expect(margineAffidabile(soloProvvigione)).toBe(false);
    expect(margineAffidabile({ ...soloProvvigione, consuntivo: 1632.05 })).toBe(true);
    const riga = { id: "a", ...soloProvvigione, margine: 52737.19, margine_perc: 97 };
    expect(orderMarginKind(riga)).toBe("missing_costs");
    expect(directMarginSummary([riga], new Set(["a"]))).toMatchObject({ margin: null, missing: 1 });
    expect(margineCantieriAFine([riga], new Set(["a"]), new Map(), new Set(["a"]))).toMatchObject({ count: 0, finiteSenzaCosti: 1 });
    const c = marginiCantieri({ righe: [{ ...riga, order_code: "A", description: null, cliente_nome: null } as never], anno: new Set(["a"]), aperti: new Set(["a"]), finite: new Set(), previsti: new Map(), soglia: 10 });
    expect(c).toMatchObject({ percento: null, elenco: [], senzaCosti: 1 });
  });
  it("a lavori iniziati chiede i costi", () => {
    expect(datiMancanti({ ...soloProvvigione, work_start_date: "2026-01-01", percentuale_avanzamento: 50 }, "2026-02-01")).toContain("costi");
  });
});

describe("la stima a fine lavori comprende le provvigioni", () => {
  // Contratto 40.000; costi a fine lavori 27.000; provvigioni 2.000; registrati oggi 21.000 più la provvigione.
  const riga = { id: "a", preventivo_totale: 40000, consuntivo: 23000, costo_provvigioni: 2000, margine: 17000, margine_perc: 42.5, work_start_date: "2026-01-01", percentuale_avanzamento: 50 };
  const previsti = new Map([["a", { costo: 27000, parziale: false }]]);
  it("11.000, cioè il 27,5%, in tutte e tre le pagine", () => {
    expect(margineFineLavori(riga, null, previsti.get("a"))).toBeCloseTo(27.5);
    expect(margineCantieriAFine([riga], new Set(["a"]), previsti, new Set()).margin).toBe(11000);
    const c = marginiCantieri({ righe: [{ ...riga, order_code: "A", description: null, cliente_nome: null } as never], anno: new Set(["a"]), aperti: new Set(["a"]), finite: new Set(), previsti, soglia: 0 });
    expect(c.percento).toBeCloseTo(27.5);
    expect(c.elenco[0]).toMatchObject({ margine: 11000, conto: "previsto" });
  });
  it("se i costi del lavoro superano il previsto valgono quelli, sempre con la provvigione una volta sola", () => {
    expect(margineCantieriAFine([{ ...riga, consuntivo: 32000 }], new Set(["a"]), previsti, new Set()).costs).toBe(32000);
  });
});

describe("lo stesso compenso in due archivi", () => {
  const c = (source: "legacy" | "generic", status: string, resto: Partial<CompensoConfrontabile> = {}): CompensoConfrontabile =>
    ({ source, beneficiaryId: "salesperson:s1", order: { id: "o1" }, ruleType: "percentage_sold", ruleValue: 5, statusInfo: { status }, ...resto });
  it("resta quello della commessa", () => {
    const righe = [c("generic", "payable"), c("legacy", "payable")];
    expect(senzaCompensiDoppi(righe)).toEqual({ righe: [righe[1]], doppi: 1 });
  });
  it("se è pagato solo quello scritto a mano resta quello: non torna da pagare", () => {
    const righe = [c("legacy", "payable"), c("generic", "paid")];
    expect(senzaCompensiDoppi(righe)).toEqual({ righe: [righe[1]], doppi: 1 });
  });
  it("persona, commessa, percentuale o importo fisso diversi non sono doppioni", () => {
    const righe = [c("legacy", "payable"), c("generic", "payable", { beneficiaryId: "altro" }), c("generic", "payable", { order: { id: "o2" } }),
      c("generic", "payable", { ruleValue: 3 }), c("generic", "payable", { ruleType: "fixed" })];
    expect(senzaCompensiDoppi(righe)).toEqual({ righe, doppi: 0 });
  });
});
