import { describe, expect, it } from "vitest";
import { arretratiIva, creditoResiduo, differenzaLipe, importiPerPeriodo, statoLiquidazione, type EsitoLiquidazione } from "@/lib/contabilita/liquidazioneContabile";

const e = (v: number, a: number, extra: Partial<EsitoLiquidazione> = {}): EsitoLiquidazione => ({
  iva_vendite: v, iva_acquisti: a, saldo: v - a, credito_precedente: 0, compensato: 0,
  da_versare: Math.max(v - a, 0), a_credito: Math.max(a - v, 0), gia_liquidato: false, fonte: "scritture", ...extra,
});

describe("importi della liquidazione periodo per periodo", () => {
  it("un'anteprima dopo un'altra anteprima mostra solo il suo periodo (Scavolo ott/nov/dic)", () => {
    const [ott, nov, dic] = importiPerPeriodo([e(32815.76, 27789.76), e(37110.16, 32658.03), e(37110.16, 32658.03)]);
    expect(ott!.iva_vendite).toBe(32815.76);
    expect(nov!.iva_vendite).toBe(4294.4);
    expect(nov!.iva_acquisti).toBe(4868.27);
    expect(nov!.a_credito).toBe(573.87);
    expect(dic!.iva_vendite).toBe(0);
    expect(dic!.da_versare).toBe(0);
  });
  it("dopo un periodo registrato il saldo è già del solo periodo", () => {
    const [, ott] = importiPerPeriodo([e(0, 0, { gia_liquidato: true, registrata_iva_vendite: 70128.45, registrata_iva_acquisti: 51326.93 }), e(32815.76, 27789.76)]);
    expect(ott!.iva_vendite).toBe(32815.76);
  });
});

// 22/12/2026: le LIPE confermate e non ancora registrate si contavano due volte.
describe("LIPE confermate ma non ancora registrate", () => {
  const lipe = (v: number, a: number, cumuloV: number, cumuloA: number, extra: Partial<EsitoLiquidazione> = {}) =>
    e(v, a, { fonte: "lipe", scritture_iva_vendite: cumuloV, scritture_iva_acquisti: cumuloA, ...extra });

  it("l'anteprima del mese dopo toglie anche l'IVA del mese con la LIPE confermata", () => {
    // Gennaio: LIPE 100/40, confermata e non registrata. Febbraio: i conti contengono gennaio + febbraio.
    const [gen, feb] = importiPerPeriodo([lipe(100, 40, 100, 40), e(160, 60)]);
    expect(gen!.iva_vendite).toBe(100);
    expect([feb!.iva_vendite, feb!.iva_acquisti, feb!.da_versare]).toEqual([60, 20, 40]);
  });

  it("due LIPE di fila che tornano coi conti non danno avvisi", () => {
    const esiti = [lipe(100, 40, 100, 40), lipe(60, 20, 160, 60)];
    const prima = arretratiIva(esiti);
    expect(prima).toEqual([{ vendite: 0, acquisti: 0 }, { vendite: 10000, acquisti: 4000 }]);
    expect(esiti.map((x, i) => differenzaLipe(x, prima[i]))).toEqual(["", ""]);
    // Senza togliere gennaio, febbraio pareva diverso dalla sua LIPE.
    expect(differenzaLipe(esiti[1])).not.toBe("");
  });

  it("una differenza vera del mese si vede, coi soli importi del mese", () => {
    const esiti = [lipe(100, 40, 100, 40), lipe(60, 20, 175, 60)];
    expect(differenzaLipe(esiti[1], arretratiIva(esiti)[1])).toMatch(/vendite 75,00.*acquisti 20,00/);
  });

  it("un periodo registrato non lascia niente sui conti", () => {
    expect(arretratiIva([lipe(100, 40, 0, 0, { gia_liquidato: true }), lipe(60, 20, 60, 20)])[1]).toEqual({ vendite: 0, acquisti: 0 });
  });

  it("il credito nato in un mese non registrato copre il debito di quello dopo", () => {
    const [gen, feb] = importiPerPeriodo([e(100, 150), e(300, 250)]);
    expect(gen!.a_credito).toBe(50);
    expect([feb!.saldo, feb!.compensato, feb!.da_versare]).toEqual([100, 50, 50]);
  });

  // Prima di registrare gennaio, il suo debito copriva sul saldo cumulato il credito di febbraio: marzo risultava
  // da versare per intero e, registrato gennaio, cambiava da solo.
  it("il credito passa da un mese all'altro anche se quelli prima hanno un debito non ancora registrato", () => {
    const daRegistrare = importiPerPeriodo([lipe(100, 40, 100, 40), e(160, 113), e(260, 163), e(260, 163)]);
    expect(daRegistrare.map((x) => [x!.compensato, x!.da_versare, x!.a_credito])).toEqual([[0, 60, 0], [0, 0, 13], [13, 37, 0], [0, 0, 0]]);
    const registrato = importiPerPeriodo([lipe(100, 40, 0, 0, { gia_liquidato: true, registrata_iva_vendite: 100, registrata_iva_acquisti: 40 }), e(60, 73), e(160, 123), e(160, 123)]);
    expect(registrato.map((x) => [x!.compensato, x!.da_versare, x!.a_credito])).toEqual(daRegistrare.map((x) => [x!.compensato, x!.da_versare, x!.a_credito]));
    // Il credito a fine anno: il debito dei mesi prima si versa, non si scala dal credito di quelli dopo.
    const fine = [lipe(100, 40, 100, 40), e(110, 95)];
    expect(creditoResiduo(importiPerPeriodo(fine))).toBe(45);
    expect(creditoResiduo(importiPerPeriodo([...fine, e(110, 95)]))).toBe(45); // un mese vuoto lo porta avanti
  });

  it("due LIPE confermate di fila: il credito della prima copre la seconda prima ancora di registrarle", () => {
    const [, feb] = importiPerPeriodo([lipe(50, 80, 50, 80, { lipe_a_credito: 30 }), lipe(100, 40, 150, 120, { lipe_a_credito: 0 })]);
    expect([feb!.iva_vendite, feb!.compensato, feb!.da_versare]).toEqual([100, 30, 30]);
  });

  it("trimestrale: l'1% è sull'IVA del trimestre, non su quella di tutto l'anno", () => {
    const [, secondo, terzo] = importiPerPeriodo([e(1000, 0, { interessi: 10 }), e(1500, 0, { interessi: 15 }), e(1560, 0, { interessi: 15.6 })]);
    expect([secondo!.da_versare, secondo!.interessi]).toEqual([500, 5]);
    expect([terzo!.da_versare, terzo!.interessi]).toEqual([60, 0]); // sotto i 100 € si versa col periodo dopo
  });

  it("LIPE riaperta dopo la registrazione: il dovuto resta quello della scrittura", () => {
    const [gen] = importiPerPeriodo([e(440, 440, { gia_liquidato: true, lipe_da_riconfermare: true, registrata_iva_vendite: 1010, registrata_iva_acquisti: 704, credito_precedente: 6 })]);
    expect([gen!.iva_vendite, gen!.iva_acquisti, gen!.compensato, gen!.da_versare]).toEqual([1010, 704, 6, 300]);
  });

  it("il credito che resta è quello dell'ultimo periodo, non la somma", () => {
    expect(creditoResiduo([])).toBe(0);
    expect(creditoResiduo([e(0, 50), e(30, 0, { credito_precedente: 50, compensato: 30, da_versare: 0 })])).toBe(20);
    expect(creditoResiduo([e(0, 50), lipe(0, 0, 0, 0, { lipe_a_credito: 35.5 })])).toBe(35.5);
  });

  it("dice quando la registrazione va aggiornata o la LIPE riconfermata", () => {
    const registrato = { gia_liquidato: true, registrata_iva_vendite: 100, registrata_iva_acquisti: 40 };
    expect(statoLiquidazione(lipe(100, 40, 0, 0, { ...registrato, da_aggiornare: true }))).toContain("da aggiornare");
    expect(statoLiquidazione(e(0, 0, { ...registrato, lipe_da_riconfermare: true }))).toContain("riconfermata");
    expect(differenzaLipe(lipe(100, 40, 0, 0, { ...registrato, da_aggiornare: true }))).toContain("credito usato o gli interessi");
  });
});
