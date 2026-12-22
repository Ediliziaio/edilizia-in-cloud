import { describe, expect, it } from "vitest";
import { acquistiPerVoce, dividiAcquisti, contoEconomicoCommessa, voceDaTipoFornitore, type ConsuntivoCommessa } from "@/lib/orders/contoEconomicoCommessa";
import { quotaCostoDiretto } from "@/hooks/useCostiDirettiPerTipo";

const consuntivo = (p: Partial<ConsuntivoCommessa> = {}): ConsuntivoCommessa => ({
  acquisti: 20000, magazzino: 1000, manodopera: 15000, persone: 9000, provvigioni: 2000, rimborsi: 100, errori: 400,
  diretti: 6000, direttiPerTipo: { professionisti: 2500, noli_servizi: 1200, nessuno: 350 }, ...p,
});
const somma = (c: ConsuntivoCommessa) => c.acquisti + c.magazzino + c.manodopera + c.provvigioni + c.rimborsi + c.errori + c.diretti;

describe("conto economico della commessa per macro-voci", () => {
  it("la somma delle voci è il consuntivo della vista del margine, anche coi costi non attribuiti", () => {
    const k = consuntivo();
    const conto = contoEconomicoCommessa({ ricavi: 100000, avanzamentoPct: 50, consuntivo: k, previsto: null, struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null } });
    expect(conto.costiConsuntivo).toBe(somma(k));
    const per = Object.fromEntries(conto.righe.map((r) => [r.key, r.consuntivo]));
    expect(per).toMatchObject({
      materiali: 21000, manodopera: 9000, subappalti: 6000, professionisti: 2500, noleggi: 1200,
      // 350 senza fornitore + 1.950 di costi diretti non attribuiti a un tipo.
      cantiere: 2300, provvigioni: 2000, rimborsi: 100, errori: 400,
    });
  });

  it("una variante cambia il ricavo aggiornato e lascia intatto il budget iniziale", () => {
    const conto = contoEconomicoCommessa({
      ricavi: 110000, ricaviBudget: 100000, avanzamentoPct: 100, consuntivo: consuntivo(),
      previsto: { materiali: 40000, manodopera: 20000, ditte: 10000 },
      struttura: { mensile: 1000, mesiPrevisti: 6, mesiMaturati: 6 },
    });
    expect(conto.ricavoMaturato).toBe(110000);
    expect(conto.marginePreventivo).toBe(30000);
    expect(conto.margineNettoPreventivo).toBe(24000);
    expect(conto.righe.find(r => r.key === "materiali")?.incidenzaPreventivo).toBe(40);
  });

  it("la scala dei margini: contribuzione, commessa, netto, e i tre si incastrano", () => {
    const k = consuntivo();
    const conto = contoEconomicoCommessa({
      ricavi: 100000, avanzamentoPct: 50, consuntivo: k,
      previsto: { materiali: 40000, manodopera: 20000, ditte: 10000 },
      struttura: { mensile: 1000, mesiPrevisti: 6, mesiMaturati: 3 },
    });
    // La squadra è la manodopera interna (persone), non le ditte.
    expect(conto.risorseDedicate.consuntivo).toBe(9000);
    expect(conto.risorseDedicate.preventivo).toBe(20000);
    // Contribuzione = ricavo maturato meno tutti i costi tranne la squadra.
    expect(conto.margineContribuzione.maturato).toBe(50000 - (somma(k) - 9000));
    // I gradini si incastrano: contribuzione − squadra = margine di commessa,
    // e meno la struttura = margine netto. Nessun numero nuovo.
    expect(conto.margineContribuzione.maturato - conto.risorseDedicate.consuntivo).toBe(conto.margineMaturato);
    expect(conto.margineMaturato - (conto.struttura.consuntivo ?? 0)).toBe(conto.margineNettoMaturato);
    expect(conto.margineContribuzione.preventivo! - conto.risorseDedicate.preventivo!).toBe(conto.marginePreventivo);
  });

  it("senza preventivo la contribuzione prevista non si inventa", () => {
    const conto = contoEconomicoCommessa({
      ricavi: 100000, avanzamentoPct: null, consuntivo: consuntivo(), previsto: null,
      struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null },
    });
    expect(conto.margineContribuzione.preventivo).toBeNull();
    expect(conto.risorseDedicate.preventivo).toBeNull();
  });

  it("confronta col previsto a questo punto dei lavori e misura le incidenze", () => {
    const conto = contoEconomicoCommessa({
      ricavi: 100000, avanzamentoPct: 50,
      consuntivo: consuntivo(),
      previsto: { materiali: 40000, manodopera: 20000, ditte: 10000 },
      struttura: { mensile: 1000, mesiPrevisti: 6, mesiMaturati: 3 },
    });
    const mat = conto.righe.find((r) => r.key === "materiali")!;
    expect(mat).toMatchObject({ preventivo: 40000, incidenzaPreventivo: 40, previstoAOggi: 20000, consuntivo: 21000, incidenzaConsuntivo: 42, scostamento: 1000 });
    const ditte = conto.righe.find((r) => r.key === "subappalti")!;
    expect(ditte.scostamento).toBe(1000);
    const prof = conto.righe.find((r) => r.key === "professionisti")!;
    expect(prof.preventivo).toBeNull();
    expect(conto.ricavoMaturato).toBe(50000);
    expect(conto.costiPreventivo).toBe(70000);
    expect(conto.marginePreventivo).toBe(30000);
    expect(conto.margineMaturato).toBe(50000 - 44500);
    expect(conto.struttura).toEqual({ preventivo: 6000, consuntivo: 3000 });
    expect(conto.margineNettoPreventivo).toBe(24000);
    expect(conto.margineNettoMaturato).toBe(5500 - 3000);
  });

  it("senza avanzamento il consuntivo si legge sul ricavo intero; senza preventivo niente confronto", () => {
    const conto = contoEconomicoCommessa({ ricavi: 10000, avanzamentoPct: null, consuntivo: consuntivo({ acquisti: 1000, magazzino: 0, manodopera: 0, persone: 0, provvigioni: 0, rimborsi: 0, errori: 0, diretti: 0, direttiPerTipo: {} }),
      previsto: { materiali: 0, manodopera: 0, ditte: 0 }, struttura: { mensile: null, mesiPrevisti: null, mesiMaturati: null } });
    expect(conto.haPreventivo).toBe(false);
    expect(conto.ricavoMaturato).toBe(10000);
    expect(conto.righe.find((r) => r.key === "materiali")).toMatchObject({ preventivo: null, scostamento: null, incidenzaConsuntivo: 10 });
    // Voci vuote e senza preventivo spariscono, tranne materiali e manodopera.
    expect(conto.righe.map((r) => r.key)).toEqual(["materiali", "manodopera"]);
    expect(conto.margineNettoMaturato).toBeNull();
  });

  it("il tipo del fornitore decide la voce", () => {
    expect(voceDaTipoFornitore("materiali")).toBe("materiali");
    expect(voceDaTipoFornitore("subappalto")).toBe("subappalti");
    expect(voceDaTipoFornitore("mezzi")).toBe("noleggi");
    expect(voceDaTipoFornitore("generali")).toBe("cantiere");
    expect(voceDaTipoFornitore(null)).toBe("cantiere");
  });

  it("quota del costo diretto con la regola della vista del margine", () => {
    const base: Parameters<typeof quotaCostoDiretto>[0] = { order_id: "o1", amount: 1000, allocations: [], purchase_order_id: null, order_external_team_id: null };
    expect(quotaCostoDiretto(base, "o1")).toBe(1000);
    expect(quotaCostoDiretto({ ...base, allocations: [{ order_id: "o1", pct: 40 }, { order_id: "o2", pct: 60 }] }, "o1")).toBe(400);
    // Ripartito: conta la ripartizione anche se il costo è intestato alla commessa.
    expect(quotaCostoDiretto({ ...base, allocations: [{ order_id: "o2", pct: 100 }] }, "o1")).toBe(0);
    expect(quotaCostoDiretto({ ...base, purchase_order_id: "po" }, "o1")).toBe(0);
    expect(quotaCostoDiretto({ ...base, order_external_team_id: "t" }, "o1")).toBe(0);
    expect(quotaCostoDiretto({ ...base, order_id: "o2" }, "o1")).toBe(0);
  });
});

it("il budget concordato di struttura prevale sulla stima corrente anche se esplicitamente zero", () => {
  for (const budgetPreventivo of [0,8400]) {
    const x = contoEconomicoCommessa({ ricavi:80000, avanzamentoPct:100,
      consuntivo:consuntivo(), previsto:{materiali:15560,manodopera:10412,ditte:22500},
      struttura:{mensile:4000,mesiPrevisti:3,mesiMaturati:3,budgetPreventivo,quotaStorica:9000}});
    expect(x.struttura).toEqual({preventivo:budgetPreventivo,consuntivo:9000});
    expect(x.margineNettoPreventivo).toBe(31528-budgetPreventivo);
  }
});

describe("gli ordini d'acquisto nella voce del loro fornitore", () => {
  const struttura: Parameters<typeof contoEconomicoCommessa>[0]["struttura"] = { mensile: null, mesiPrevisti: null, mesiMaturati: null };
  const conto = (p: Partial<ConsuntivoCommessa>) => contoEconomicoCommessa({ ricavi: 100000, avanzamentoPct: 50, consuntivo: consuntivo(p), previsto: null, struttura });
  const voci = (x: ReturnType<typeof conto>) => Object.fromEntries(x.righe.map(r => [r.key, r.consuntivo]));
  const ordini = [
    { registrato: 3000, impegno: 2000, suppliers: { tipo: "mezzi" } },
    { registrato: 0, impegno: 1000, suppliers: { tipo: "noli_servizi" } },
    { registrato: 4000, impegno: 0, suppliers: { tipo: "subappalto" } },
    { registrato: 6000, impegno: 1000, suppliers: { tipo: "materiali" } },
    { registrato: 1000, impegno: 500, suppliers: { tipo: "generali" } },
    { registrato: 1500, impegno: 0, suppliers: null },
  ];

  it("il noleggio va in «Noleggi e mezzi», la posa in «Subappalti»; senza tipo certo resta in Materiali", () => {
    const prima = conto({}), dopo = conto({ acquistiPerVoce: acquistiPerVoce(ordini) });
    // 1.200 di costi diretti di noleggio + 5.000 + 1.000 di ordini.
    expect(voci(dopo)).toMatchObject({ noleggi: 7200, subappalti: 10000, materiali: 11000, cantiere: 2300 });
    expect(dopo.costiConsuntivo).toBe(prima.costiConsuntivo);
    expect(dopo.margineMaturato).toBe(prima.margineMaturato);
    // Una ditta con l'ordine non diventa squadra dell'azienda.
    expect(dopo.risorseDedicate).toEqual(prima.risorseDedicate);
    expect(dopo.margineContribuzione).toEqual(prima.margineContribuzione);
  });

  it("impegni e costi registrati si dividono con la stessa regola", () => {
    expect(acquistiPerVoce(ordini, "impegno")).toEqual({ noleggi: 3000, materiali: 1500 });
    expect(acquistiPerVoce(ordini, "registrato")).toEqual({ noleggi: 3000, subappalti: 4000, materiali: 8500 });
    const tutto = acquistiPerVoce(ordini);
    expect(Object.values(tutto).reduce((s, v) => s + v, 0)).toBe(20000);
  });

  it("se la divisione non torna col totale della vista, tutto resta in Materiali", () => {
    const prima = conto({}), dopo = conto({ acquistiPerVoce: { noleggi: 20000.01 } });
    expect(voci(dopo)).toEqual(voci(prima));
    expect(voci(conto({ acquistiPerVoce: { errori: 500, manodopera: 500 } }))).toEqual(voci(prima));
  });

  it("consuntivo, registrato e impegni restano coerenti anche quando la divisione non regge", () => {
    expect(dividiAcquisti(ordini, 20000).impegno).toEqual({ noleggi: 3000, materiali: 1500 });
    // La vista conta meno di quanto si sposterebbe: tutto in Materiali, impegni compresi.
    expect(dividiAcquisti(ordini, 9000)).toEqual({ tutto: { materiali: 20000 }, registrato: { materiali: 15500 }, impegno: { materiali: 4500 } });
  });

  it("i centesimi non si perdono nel dividere", () => {
    const k = { acquisti: 0.3, magazzino: 0, manodopera: 0, persone: 0, provvigioni: 0, rimborsi: 0, errori: 0, diretti: 0, direttiPerTipo: {} };
    const righe = [0.1, 0.2].map((registrato, i) => ({ registrato, impegno: 0, suppliers: { tipo: i ? "mezzi" : null } }));
    const x = conto({ ...k, acquistiPerVoce: acquistiPerVoce(righe) });
    expect(voci(x)).toMatchObject({ materiali: 0.1, noleggi: 0.2 });
    expect(x.costiConsuntivo).toBe(0.3);
  });
});
