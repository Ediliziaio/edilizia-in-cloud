import { describe, expect, it } from "vitest";
import { maturatoDaTotaleConImpegni, ordineNeiTreInsiemi, previsioneAFinire, simulaRitardo, vociDaConto, type InputPrevisione } from "@/lib/orders/previsioneAFinire";

/** Il prospetto del §3 del master prompt: dati sintetici. */
const prospetto: InputPrevisione = {
  ricavi: { budget: 120_000, maturati: 60_000, finali: 120_000 },
  voci: [
    { key: "materiali", label: "Materiali", budget: 50_000, maturato: 28_000, coperto: 12_000, libero: 14_000 },
    { key: "manodopera", label: "Manodopera interna", budget: 25_000, maturato: 13_000, coperto: 0, libero: 14_000 },
    { key: "subappalti", label: "Prestazioni esterne", budget: 15_000, maturato: 7_000, coperto: 7_000, libero: 2_000 },
  ],
  struttura: { budget: 12_000, maturata: 6_000, futura: 9_000 },
};

describe("previsioneAFinire", () => {
  it("prospetto del §3: 48.000 maturati, 19.000 coperti, 30.000 liberi → finale 97.000", () => {
    const p = previsioneAFinire(prospetto);
    expect(p.costiDiretti).toEqual({ budget: 90_000, consuntivo: 48_000, aFinire: 49_000, finale: 97_000, delta: 7_000 });
    expect(p.margineDiretto).toEqual({ budget: 30_000, consuntivo: 12_000, aFinire: 11_000, finale: 23_000, delta: -7_000 });
    expect(p.struttura).toEqual({ budget: 12_000, consuntivo: 6_000, aFinire: 9_000, finale: 15_000, delta: 3_000 });
    expect(p.margineDopoStruttura).toEqual({ budget: 18_000, consuntivo: 6_000, aFinire: 2_000, finale: 8_000, delta: -10_000 });
    expect(p.marginePct).toEqual({ budget: 15, consuntivo: 10, aFinire: 3.33, finale: 6.67, delta: -8.33 });
    expect(p.stimaCompleta).toBe(true);
  });

  it("il vecchio totale di 67.000 con gli impegni dentro non diventa 116.000", () => {
    const maturato = maturatoDaTotaleConImpegni(67_000, 19_000);
    expect(maturato).toBe(48_000);
    expect(maturato + 19_000 + 30_000).toBe(97_000);
  });

  it("le cause chiudono sul totale perso: 7.000 di costi diretti e 3.000 di struttura", () => {
    const p = previsioneAFinire(prospetto);
    expect(p.cause).toHaveLength(4);
    const totale = p.cause.reduce((s, c) => s + c.impatto, 0);
    expect(totale).toBe(p.margineDopoStruttura.delta);
    expect(p.cause.find((c) => c.key === "struttura")?.impatto).toBe(-3_000);
    expect(p.cause.filter((c) => c.key !== "struttura").reduce((s, c) => s + c.impatto, 0)).toBe(-7_000);
  });

  it("stima mancante non è zero: il finale resta sospeso, il consuntivo no", () => {
    const p = previsioneAFinire({ ...prospetto, voci: [...prospetto.voci.slice(0, 2), { ...prospetto.voci[2], libero: null }] });
    expect(p.stimaCompleta).toBe(false);
    expect(p.vociDaStimare).toEqual(["Prestazioni esterne"]);
    expect(p.costiDiretti.finale).toBeNull();
    expect(p.margineDopoStruttura.finale).toBeNull();
    expect(p.costiDiretti.consuntivo).toBe(48_000);
  });

  it("SAL assente: margine ad oggi sospeso, finale leggibile", () => {
    const p = previsioneAFinire({ ...prospetto, ricavi: { ...prospetto.ricavi, maturati: null } });
    expect(p.margineDiretto.consuntivo).toBeNull();
    expect(p.marginePct.consuntivo).toBeNull();
    expect(p.margineDopoStruttura.finale).toBe(8_000);
  });

  it("budget mancante e budget zero approvato sono stati diversi", () => {
    const voce = { key: "rifiuti", label: "Rifiuti", maturato: 500, coperto: 0, libero: 0 };
    const senza = previsioneAFinire({ ...prospetto, voci: [{ ...voce, budget: null }] }).voci[0];
    const zero = previsioneAFinire({ ...prospetto, voci: [{ ...voce, budget: 0 }] }).voci[0];
    expect(senza.budget).toBeNull();
    expect(senza.fuoriBudget).toBe(true);
    expect(zero.budget).toBe(0);
    expect(zero.fuoriBudget).toBe(false);
    expect(senza.delta).toBe(500);
  });

  it("struttura ignota: margine diretto leggibile, dopo struttura no", () => {
    const p = previsioneAFinire({ ...prospetto, struttura: { budget: null, maturata: null, futura: null } });
    expect(p.margineDiretto.finale).toBe(23_000);
    expect(p.margineDopoStruttura.finale).toBeNull();
    expect(p.stimaCompleta).toBe(false);
  });

  it("ricavi zero: percentuale assente, non zero", () => {
    const p = previsioneAFinire({ ...prospetto, ricavi: { budget: 0, maturati: 0, finali: 0 } });
    expect(p.marginePct.finale).toBeNull();
  });
});

describe("ordine d'acquisto nei tre insiemi", () => {
  it("ODA 10.000, eseguito 4.000, fatturato 3.000", () => {
    expect(ordineNeiTreInsiemi({ ordinato: 10_000, eseguitoValidato: 4_000, fatturato: 3_000 }))
      .toEqual({ maturato: 4_000, provvisorio: 1_000, coperto: 6_000 });
  });
  it("arriva la fattura dei 1.000 mancanti: il totale non cambia", () => {
    const dopo = ordineNeiTreInsiemi({ ordinato: 10_000, eseguitoValidato: 4_000, fatturato: 4_000 });
    expect(dopo).toEqual({ maturato: 4_000, provvisorio: 0, coperto: 6_000 });
  });
});

describe("struttura e ritardo", () => {
  it("12.000 al mese su quattro cantieri: un mese in più toglie 3.000 di margine", () => {
    const quota = 12_000 / 4;
    const base = previsioneAFinire(prospetto);
    const tardi = simulaRitardo(prospetto, 1, quota);
    expect(tardi.margineDopoStruttura.finale).toBe((base.margineDopoStruttura.finale ?? 0) - 3_000);
    expect(tardi.margineDiretto.finale).toBe(base.margineDiretto.finale);
  });
  it("diretto positivo, negativo dopo la struttura", () => {
    const p = previsioneAFinire({
      ricavi: { budget: 10_000, maturati: 10_000, finali: 10_000 },
      voci: [{ key: "m", label: "Materiali", budget: 8_000, maturato: 8_000, coperto: 0, libero: 0 }],
      struttura: { budget: 3_000, maturata: 3_000, futura: 0 },
    });
    expect(p.margineDiretto.finale).toBe(2_000);
    expect(p.margineDopoStruttura.finale).toBe(-1_000);
  });
});

describe("dalle righe del conto ai tre insiemi", () => {
  const righe: Parameters<typeof vociDaConto>[0] = [
    { key: "materiali", label: "Materiali", gruppo: "diretti" as const, preventivo: 50_000, consuntivo: 40_000 },
    { key: "manodopera", label: "Manodopera", gruppo: "diretti" as const, preventivo: null, consuntivo: 896 },
    { key: "provvigioni", label: "Provvigioni", gruppo: "commerciali" as const, preventivo: null, consuntivo: 1_400 },
  ];
  it("conserva il credito maturato anche quando il totale è inferiore all'ordine aperto", () => {
    const { voci } = vociDaConto([{ ...righe[0], consuntivo: 800, preventivo: 800 }], {
      impegniInclusi: { materiali: 1000 },
    });
    expect(voci[0]).toMatchObject({ maturato: -200, coperto: 1000, libero: 0 });
    const p = previsioneAFinire({ ricavi: { budget: 1200, maturati: 0, finali: 1200 }, voci,
      struttura: { budget: null, maturata: null, futura: null } });
    expect(p.costiDiretti).toMatchObject({ consuntivo: -200, aFinire: 1000, finale: 800 });
    expect(p.margineDiretto.finale).toBe(400);
  });
  it("gli ODA dentro il consuntivo passano al coperto una volta sola", () => {
    const { voci, approssimate } = vociDaConto(righe, { impegniInclusi: { materiali: 12_000 } });
    expect(voci[0]).toMatchObject({ maturato: 28_000, coperto: 12_000, libero: 10_000 });
    expect(approssimate).toEqual(["materiali"]);
  });
  it("senza budget e senza stima la voce resta da stimare; le commerciali non hanno residuo", () => {
    const { voci } = vociDaConto(righe);
    expect(voci[1].libero).toBeNull();
    expect(voci[2].libero).toBe(0);
  });
  it("un subappalto ancora da maturare entra come coperto anche se la voce non aveva costi", () => {
    const { voci } = vociDaConto(righe, { impegniAggiuntivi: { subappalti: { label: "Subappalti e ditte", importo: 28_000 } }, stime: { manodopera: 500, subappalti: 0 } });
    const p = previsioneAFinire({ ricavi: { budget: 28_000, maturati: null, finali: 28_000 }, voci, struttura: { budget: null, maturata: null, futura: null } });
    expect(p.voci.find((v) => v.key === "subappalti")).toMatchObject({ consuntivo: 0, coperto: 28_000, finale: 28_000, fuoriBudget: true });
    expect(p.costiFinaliNoti).toBe(40_000 + 10_000 + 896 + 500 + 1_400 + 28_000);
  });
  it("stima mancante: i costi già certi danno il margine massimo possibile", () => {
    const { voci } = vociDaConto(righe);
    const p = previsioneAFinire({ ricavi: { budget: 60_000, maturati: null, finali: 60_000 }, voci, struttura: { budget: null, maturata: null, futura: null } });
    expect(p.costiDiretti.finale).toBeNull();
    expect(p.margineDirettoMassimo).toBe(60_000 - (50_000 + 896 + 1_400));
  });
  describe("budget già raggiunto (A05)", () => {
    const voce = (preventivo: number | null, consuntivo: number) => ({ key: "materiali", label: "Materiali", gruppo: "diretti" as const, preventivo, consuntivo });
    const finale = (voci: ReturnType<typeof vociDaConto>["voci"]) => previsioneAFinire({
      ricavi: { budget: 100_000, maturati: 20_000, finali: 100_000 }, voci, struttura: { budget: 0, maturata: 0, futura: 0 } });
    it.each([[10_000, 10_000], [10_000, 12_000], [0, 500]])("budget %d, spesi %d, lavori in corso: da stimare", (b, c) => {
      const { voci, approssimate } = vociDaConto([voce(b, c)]);
      expect(voci[0].libero).toBeNull();
      expect(approssimate).toEqual([]);
      const p = finale(voci);
      expect(p.stimaCompleta).toBe(false);
      expect(p.costiDiretti.finale).toBeNull();
      expect(p.margineDiretto.finale).toBeNull();
      expect(p.vociDaStimare).toEqual(["Materiali"]);
      expect(p.costiFinaliNoti).toBe(c);
    });
    it.each([[10_001, 1], [12_500, 500]])("consuntivo %d con %d di ordine ancora aperto: lo speso ha finito il budget, resta da stimare", (c, i) => {
      const { voci, approssimate } = vociDaConto([voce(10_000, c)], { impegniInclusi: { materiali: i } });
      expect(voci[0]).toMatchObject({ maturato: c - i, coperto: i, libero: null });
      expect(approssimate).toEqual([]);
      expect(finale(voci)).toMatchObject({ stimaCompleta: false, costiFinaliNoti: c });
    });
    it("se a coprire il budget sono gli ordini, e lo speso è sotto, il residuo è zero", () => {
      expect(vociDaConto([voce(15_248, 15_248)], { impegniInclusi: { materiali: 11_748 } }).voci[0])
        .toMatchObject({ maturato: 3_500, coperto: 11_748, libero: 0 });
    });
    it("la stima a mano vince, anche zero", () => {
      for (const stima of [0, 750]) {
        const p = finale(vociDaConto([voce(10_000, 10_000)], { stime: { materiali: stima } }).voci);
        expect(p.stimaCompleta).toBe(true);
        expect(p.costiDiretti.finale).toBe(10_000 + stima);
      }
    });
    it("lavori terminati, voci commerciali e voci a zero mai usate restano senza residuo", () => {
      expect(vociDaConto([voce(10_000, 10_000)], { lavoriTerminati: true }).voci[0].libero).toBe(0);
      expect(vociDaConto([{ ...voce(790, 790), gruppo: "commerciali" }]).voci[0].libero).toBe(0);
      expect(vociDaConto([voce(0, 0)]).voci[0].libero).toBe(0);
    });
  });
});

it("quota struttura maturata ignota: anche «a finire» resta vuoto, non zero", () => {
  const p = previsioneAFinire({ ricavi: { budget: 100, maturati: 100, finali: 100 }, voci: [], struttura: { budget: null, maturata: null, futura: 0 } });
  expect(p.struttura).toMatchObject({ consuntivo: null, aFinire: null, finale: null });
  expect(p.margineDopoStruttura.aFinire).toBeNull();
  const nota = previsioneAFinire({ ricavi: { budget: 100, maturati: 100, finali: 100 }, voci: [], struttura: { budget: null, maturata: 10, futura: 0 } });
  expect(nota.struttura).toMatchObject({ aFinire: 0, finale: 10 });
});

it("un piano parziale non fa passare ogni costo per uno sforamento", () => {
  const p = previsioneAFinire({
    ...prospetto, budgetIncompleto: true,
    voci: prospetto.voci.map(v => ({...v, budget: null as number | null})),
  });
  expect(p.costiDiretti.finale).toBe(97000);
  expect(p.margineDopoStruttura.finale).toBe(8000);
  expect(p.margineDopoStruttura.delta).toBeNull();
  expect(p.voci.every(v => !v.fuoriBudget && v.delta === null)).toBe(true);
  expect(p.cause).toEqual([]);
});
