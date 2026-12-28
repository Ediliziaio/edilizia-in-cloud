import { describe, expect, it } from "vitest";
import { buildCostsOverview, costiDaPagare, dividiPerNatura, periodRange, periodLabel } from "@/components/costi/CostsOverviewTab";
import type { UnifiedCost } from "@/lib/costsUtils";

/**
 * Verifica funzionale della Panoramica Costi per periodo (mese/trimestre/anno),
 * introdotta il 12/7/2026: KPI, confronto col periodo precedente, ripartizione
 * per voce e trend 12 mesi con evidenziazione del periodo selezionato.
 */
function cost(partial: Partial<UnifiedCost> & { amount: number; due_date: string }): UnifiedCost {
  return {
    id: Math.random().toString(36).slice(2),
    name: "Costo test",
    cost_type: "variable",
    category: "Fornitori",
    recurrence: "una_tantum",
    is_paid: false,
    paid_date: null,
    notes: null,
    order_id: null,
    order: null,
    isFromOrder: false,
    ...partial,
  } as UnifiedCost;
}

// Fixture: luglio 2026 selezionato
const LUGLIO = new Date(2026, 6, 15);
const FIXTURE: UnifiedCost[] = [
  // Luglio 2026 (mese selezionato)
  cost({ amount: 1000, due_date: "2026-07-05", category: "Personale", is_paid: true }),
  cost({ amount: 500,  due_date: "2026-07-20", category: "Fornitori" }),
  // Giugno 2026 (mese prec. / stesso trimestre? No: giu = Q2, lug = Q3)
  cost({ amount: 2000, due_date: "2026-06-10", category: "Personale" }),
  // Agosto 2026 (stesso trimestre Q3, mese diverso)
  cost({ amount: 300,  due_date: "2026-08-01", category: "Provvigioni" }),
  // Aprile 2026 (Q2 = trimestre precedente di Q3)
  cost({ amount: 700,  due_date: "2026-04-15", category: "Fornitori" }),
  // Anno precedente (2025)
  cost({ amount: 9000, due_date: "2025-07-15", category: "Personale" }),
  // Scadenza sentinella e nulla → sempre esclusi
  cost({ amount: 99999, due_date: "9999-12-31" }),
  cost({ amount: 88888, due_date: "" }),
];

describe("Panoramica Costi — periodi", () => {
  it("mese: totali, pagato e confronto col mese precedente", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "mese");
    expect(r.totalePeriodo).toBe(1500);           // 1000 + 500
    expect(r.pagatoPeriodo).toBe(1000);
    expect(r.daPagarePeriodo).toBe(500);
    expect(r.totalePrec).toBe(2000);              // giugno
  });

  it("trimestre: aggrega Q3 (lug+ago) e confronta con Q2 (apr+giu)", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "trimestre");
    expect(r.totalePeriodo).toBe(1800);           // 1000 + 500 + 300
    expect(r.totalePrec).toBe(2700);              // 2000 (giu) + 700 (apr)
  });

  it("anno: aggrega il 2026 e confronta col 2025", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "anno");
    expect(r.totalePeriodo).toBe(4500);           // tutti i 2026: 1000+500+2000+300+700
    expect(r.totalePrec).toBe(9000);              // 2025
  });

  it("le voci sono ordinate per importo e le categorie normalizzate", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "anno");
    expect(r.voci[0].nome).toBe("Personale");                 // 3000
    expect(r.voci[1].nome).toBe("Materiali & fornitori");     // Fornitori normalizzato, 1200
    expect(r.voci.map(v => v.nome)).toContain("Provvigioni");
  });

  it("trend: 12 mesi, totale = personale + altro, evidenzia il periodo selezionato", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "trimestre");
    expect(r.trend).toHaveLength(12);
    const lug = r.trend.find(t => t.key === "2026-07")!;
    expect(lug.personale).toBe(1000);
    expect(lug.altro).toBe(500);
    expect(lug.totale).toBe(1500);
    expect(lug.inPeriodo).toBe(true);             // luglio ∈ Q3
    const giu = r.trend.find(t => t.key === "2026-06")!;
    expect(giu.inPeriodo).toBe(false);            // giugno ∈ Q2
    // Con mode=anno anche giugno è nel periodo
    const anno = buildCostsOverview(FIXTURE, LUGLIO, "anno");
    expect(anno.trend.find(t => t.key === "2026-06")!.inPeriodo).toBe(true);
  });

  it("periodRange e periodLabel per le tre modalità", () => {
    expect(periodRange(LUGLIO, "mese").start.getMonth()).toBe(6);
    expect(periodRange(LUGLIO, "trimestre").start.getMonth()).toBe(6);  // Q3 = lug
    expect(periodRange(LUGLIO, "trimestre").end.getMonth()).toBe(8);    // set
    expect(periodRange(LUGLIO, "anno").start.getMonth()).toBe(0);
    expect(periodLabel(LUGLIO, "mese")).toBe("luglio");
    expect(periodLabel(LUGLIO, "trimestre")).toBe("3° trimestre");
    expect(periodLabel(LUGLIO, "anno")).toBe("2026");
  });

  it("scadenze sentinella (9999-12-31) e vuote restano fuori da tutto", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "anno");
    expect(r.totalePeriodo).toBeLessThan(80000);
    expect(r.trend.every(t => t.totale < 80000)).toBe(true);
  });

  it("ma i costi senza scadenza vengono DICHIARATI (conteggio + euro)", () => {
    const r = buildCostsOverview(FIXTURE, LUGLIO, "mese");
    expect(r.senzaScadenza.count).toBe(2);          // sentinella + vuota
    expect(r.senzaScadenza.totale).toBe(99999 + 88888);
  });
});

it("ricompone il totale senza considerare pagati o dovuti i lordi e gli oneri presunti", () => {
  const input = [
    cost({id:"employee-salary-1",amount:2000,due_date:"2026-07-31",is_paid:true,isFromOrder:true}),
    cost({id:"employee-salary-1_inps",amount:500,due_date:"2026-07-31",isFromOrder:true}),
    cost({amount:100,due_date:"2026-07-01",is_paid:true}),
    cost({amount:70,due_date:"2026-07-02",isFromOrder:true}),
  ];
  for (const mode of ["mese","trimestre","anno"] as const) {
    expect(buildCostsOverview(input,LUGLIO,mode)).toMatchObject({
      totalePeriodo:2670,registrati:100,altriModuli:70,personaleStimato:2500,pagatoPeriodo:100,daPagarePeriodo:70
    });
  }
});

describe("fissi, variabili e di commessa; cosa c'è da pagare", () => {
  it("le tre parti sommano al totale del periodo e chi ha una commessa sta di là", () => {
    const righe = [
      cost({ amount: 100, due_date: "2026-07-05", cost_type: "fixed" }),
      cost({ amount: 50, due_date: "2026-07-10" }),
      cost({ amount: 30, due_date: "2026-07-20", cost_type: "fixed", order_id: "c1" }),
      cost({ amount: 999, due_date: "2026-06-30" }),
      cost({ amount: 999, due_date: "2026-07-12", annullato_il: "2026-07-13" }),
    ];
    const parti = dividiPerNatura(righe, LUGLIO, "mese");
    expect([parti.fissi.totale, parti.variabili.totale, parti.commessa.totale]).toEqual([100, 50, 30]);
    expect(parti.fissi.totale + parti.variabili.totale + parti.commessa.totale).toBe(buildCostsOverview(righe, LUGLIO, "mese").totalePeriodo);
  });
  it("oggi non è ancora scaduto; pagati, annullati, senza data e stime del personale restano fuori", () => {
    const righe = [
      cost({ amount: 1, due_date: "2026-07-14" }),
      cost({ amount: 2, due_date: "2026-07-15" }),
      cost({ amount: 9, due_date: "2026-07-15" }),
      cost({ amount: 3, due_date: "2026-08-01" }),
      cost({ amount: 4, due_date: "2026-07-01", is_paid: true }),
      cost({ amount: 5, due_date: "2026-07-01", annullato_il: "2026-07-02" }),
      cost({ amount: 6, due_date: "" }),
      cost({ amount: 7, due_date: "2026-07-01", id: "employee-salary-1" }),
    ];
    const { scaduti, prossimi } = costiDaPagare(righe, new Date(2026, 6, 15));
    expect(scaduti.map((c) => c.amount)).toEqual([1]);
    expect(prossimi.map((c) => c.amount)).toEqual([9, 2, 3]);
  });

  it("con le rate conta quello che resta, con la data di ogni rata (difetto 90)", () => {
    const fattura = cost({ id: "c1", amount: 200, due_date: "2026-07-01" });
    const rate = new Map([["c1", [
      { id: "r0", scadenza: "2026-06-01", residuo: 0 },
      { id: "r1", scadenza: "2026-07-10", residuo: 122 },
      { id: "r2", scadenza: "2026-08-10", residuo: null },
    ]]]);
    const { scaduti, prossimi } = costiDaPagare([fattura], new Date(2026, 6, 15), rate);
    expect(scaduti.map((c) => [c.due_date, c.daPagare])).toEqual([["2026-07-10", 122]]);
    expect(prossimi.map((c) => [c.due_date, c.daPagare])).toEqual([["2026-08-10", null]]);
  });
});
