import { describe, expect, it } from "vitest";
import { buildForecastLedger, emptyForecastSources, sediciDelMeseDopo, type ReceivedInvoiceRow } from "@/lib/finance/forecastLedger";

const today = "2026-11-01";
const fattura = (patch: Partial<ReceivedInvoiceRow> = {}): ReceivedInvoiceRow => ({
  id: "f1", cedente_ragione_sociale: "Bonarrigo Forniture", numero_fattura: "12", data_fattura: "2026-10-30",
  tipo_documento: "TD01", stato: "non_letta", storico_esterno: false, company_cost_id: null, purchase_order_id: null,
  piano_pagamento: [
    { scadenza: "2026-11-30", importo: 3333.33, modalita: "MP12" },
    { scadenza: "2026-12-31", importo: 3333.33, modalita: "MP12" },
    { scadenza: "2027-01-31", importo: 3333.34, modalita: "MP12" },
  ],
  netto_a_pagare: 10000, totale_documento: 10000, ritenuta_importo: null, ...patch,
});
const uscite = (s: ReturnType<typeof emptyForecastSources>) => buildForecastLedger(s, today).movements.filter((m) => m.direction === "out");

describe("previsionale: fatture arrivate ma non ancora registrate (01/11/2026)", () => {
  it("le RiBa dell'XML escono alle loro date, come stima", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [fattura()];
    const u = uscite(s);
    expect(u.map((m) => [m.date, m.cents])).toEqual([["2026-11-30", 333333], ["2026-12-31", 333333], ["2027-01-31", 333334]]);
    expect(u.every((m) => m.estimated && m.source === "RiBa da fattura da registrare")).toBe(true);
    expect(u[0].description).toBe("Bonarrigo Forniture · fattura 12 · RiBa 1 di 3");
  });

  it("pagata per intero con la data sulla fattura: non è più un'uscita, anche se le rate non hanno la data", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [fattura({ pagata_il: "2026-10-15" })];
    expect(uscite(s)).toEqual([]);
  });

  it("già registrata (costo), nota di credito, autofattura, storico o rifiutata: niente", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [
      fattura({ id: "a", company_cost_id: "c1" }), fattura({ id: "b", tipo_documento: "TD04" }),
      fattura({ id: "c", tipo_documento: "self_invoice" }), fattura({ id: "d", storico_esterno: true }),
      fattura({ id: "e", stato: "rifiutata" }),
    ];
    expect(uscite(s)).toHaveLength(0);
  });

  it("la fattura di un ordine d'acquisto prende il posto della stima dell'ordine", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "ricevuto", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    const soloOrdine = uscite(s).length;
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1" })];
    const u = uscite(s);
    expect(soloOrdine).toBe(1);
    expect(u.filter((m) => m.id.startsWith("fattura-ricevuta:"))).toHaveLength(3);
    expect(u.some((m) => !m.id.startsWith("fattura-ricevuta:"))).toBe(false);
  });

  it("una fattura interamente pagata non fa ricomparire nel piano il suo ordine", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "ricevuto", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1", pagata_il: "2026-10-31" })];
    expect(uscite(s)).toEqual([]);
  });

  it("se la fattura pagata è parziale segnala il residuo non riconciliato", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "parziale", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1", pagata_il: "2026-10-31", totale_documento: 6000 })];
    const piano = buildForecastLedger(s, today);
    expect(piano.movements.filter(m => m.direction === "out")).toEqual([]);
    expect(piano.warnings.some(w => w.includes("ODA-1") && w.includes("residuo"))).toBe(true);
  });

  it("se una fattura collegata è inferiore all'ordine avvisa che il residuo non è ancora riconciliato", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "parziale", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1", totale_documento: 6000, netto_a_pagare: 6000, piano_pagamento: [{ scadenza: "2026-11-30", importo: 6000 }] })];
    const piano = buildForecastLedger(s, today);
    expect(piano.warnings.some(w => w.includes("ODA-1") && w.includes("residuo"))).toBe(true);
    expect(piano.movements.find(m => m.id === "fattura-ricevuta:f1:1")?.cents).toBe(600000);
  });

  it("avvisa quando un costo collegato esclude l'ordine ma il residuo non è verificabile", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "parziale", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    s.costs = [{ id: "c1", name: "ODA-1", amount: 3000, vat_rate: 0, due_date: "2026-11-30", is_paid: false, purchase_order_id: "oda1" } as never];
    expect(buildForecastLedger(s, today).warnings.some(w => w.includes("ODA-1") && w.includes("residuo"))).toBe(true);
  });

  it("avvisa quando l'importo della fattura collegata non è disponibile", () => {
    const s = emptyForecastSources();
    s.purchases = [{ id: "oda1", total: 10000, status: "parziale", oda_number: "ODA-1", order_id: null, issue_date: "2026-10-01", expected_delivery_date: null, payment_terms_base: null, payment_terms_giorni: null } as never];
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1", totale_documento: null })];
    expect(buildForecastLedger(s, today).warnings.some(w => w.includes("ODA-1") && w.includes("residuo"))).toBe(true);
  });

  it("parcella con ritenuta d'acconto: si paga il netto e nasce l'F24 1040 il 16 del mese dopo", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [fattura({ id: "p", piano_pagamento: [{ scadenza: "2026-11-20", importo: 1020 }], netto_a_pagare: 1020, totale_documento: 1220, ritenuta_importo: 200 })];
    const u = uscite(s);
    expect(u.find((m) => m.id === "fattura-ricevuta:p:1")?.cents).toBe(102000);
    const f24 = u.find((m) => m.id === "f24-1040:p");
    expect(f24).toMatchObject({ date: "2026-12-16", cents: 20000, category: "fisco", estimated: true });
  });

  it("il 1040 non si stima se l'F24 di quel mese è già registrato; vale anche per le fatture già costo", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [fattura({ id: "p", company_cost_id: "c9", piano_pagamento: [{ scadenza: "2026-11-20", importo: 1020 }], ritenuta_importo: 200 })];
    expect(uscite(s).find((m) => m.id === "f24-1040:p")).toBeDefined();
    // Nell'F24 il mese delle ritenute è quello del pagamento (novembre), non della scadenza (dicembre).
    s.taxes = [{ id: "t", importo: 200, data_scadenza: "2026-12-16", tributo_descrizione: "1040", tributo_code: "1040", anno: 2026, mese: 12 }];
    expect(uscite(s).find((m) => m.id === "f24-1040:p")).toBeDefined();
    s.taxes = [];
    // Anche già pagato: l'F24 registrato toglie la stima.
    s.f24Ritenute = [{ anno: 2026, mese: 11, tributo_code: "1040", stato: "pagato" }];
    expect(uscite(s).find((m) => m.id === "f24-1040:p")).toBeUndefined();
  });

  it("il 16 del mese dopo, anche a dicembre", () => {
    expect(sediciDelMeseDopo("2026-11-20")).toBe("2026-12-16");
    expect(sediciDelMeseDopo("2026-12-05")).toBe("2027-01-16");
  });
});

describe("previsionale: la fattura della ditta già in commessa non si conta due volte (01/11/2026)", () => {
  it("fattura non registrata di una ditta ancora da pagare in commessa: da collegare, non nel piano", () => {
    const s = emptyForecastSources();
    s.teams = [{ id: "t1", total_cost: 10000, vat_rate: 0, payment_date: "2026-11-30", is_paid: false, order_id: "o1",
      external_team: { name: "Edil Rossi", subappaltatore: { piva: "IT01234567890" } } }];
    s.receivedInvoices = [fattura({ cedente_piva: "01234567890" })];
    const piano = buildForecastLedger(s, today);
    const fatture = piano.movements.filter((m) => m.id.startsWith("fattura-ricevuta:"));
    expect(fatture.every((m) => m.possibleDuplicate)).toBe(true);
    expect(piano.movements.find((m) => m.id === "squadra:t1")?.possibleDuplicate).toBeFalsy();
  });

  it("pagata la ditta in commessa, la fattura torna nel piano", () => {
    const s = emptyForecastSources();
    s.teams = [{ id: "t1", total_cost: 10000, vat_rate: 0, payment_date: "2026-11-30", is_paid: true, order_id: "o1",
      external_team: { name: "Edil Rossi", subappaltatore: { piva: "01234567890" } } }];
    s.receivedInvoices = [fattura({ cedente_piva: "01234567890" })];
    expect(buildForecastLedger(s, today).movements.filter((m) => m.id.startsWith("fattura-ricevuta:")).some((m) => m.possibleDuplicate)).toBe(false);
  });
});

describe("previsionale: fattura di un ordine già ricevuto (01/11/2026)", () => {
  it("l'ordine ricevuto ha già il suo costo: la fattura non registrata resta da collegare", () => {
    const s = emptyForecastSources();
    s.costs = [{ id: "c1", name: "ODA-1", amount: 10000, vat_rate: 22, due_date: "2026-11-30", is_paid: false, purchase_order_id: "oda1" } as never];
    s.receivedInvoices = [fattura({ purchase_order_id: "oda1" })];
    const fatture = buildForecastLedger(s, today).movements.filter((m) => m.id.startsWith("fattura-ricevuta:"));
    expect(fatture.length).toBeGreaterThan(0);
    expect(fatture.every((m) => m.possibleDuplicate)).toBe(true);
  });

  it("il 1040 di una fattura rifiutata o di un mese già scaduto non si stima", () => {
    const s = emptyForecastSources();
    s.receivedInvoices = [
      fattura({ id: "r", stato: "rifiutata", piano_pagamento: [{ scadenza: "2026-11-20", importo: 1020 }], ritenuta_importo: 200 }),
      fattura({ id: "v", piano_pagamento: [{ scadenza: "2026-08-20", importo: 1020 }], ritenuta_importo: 200 }),
    ];
    expect(uscite(s).filter((m) => m.id.startsWith("f24-1040:"))).toHaveLength(0);
  });
});

describe("1040 su tranche in mesi diversi",()=>{
  const setup=()=>{
    const s=emptyForecastSources();
    s.receivedInvoices=[fattura({id:"due",ritenuta_importo:400,netto_a_pagare:2040,totale_documento:2440,
      pagata_il:"2026-11-10",piano_pagamento:["2026-10-10","2026-11-10"].map(pagata_il=>({pagata_il,scadenza:pagata_il,importo:1020}))})];
    return s;
  };
  const stime=(s:ReturnType<typeof setup>,giorno="2026-11-11")=>buildForecastLedger(s,giorno).movements
    .filter(x=>x.id.startsWith("f24-1040:")).map(x=>[x.date,x.cents]);
  it("mantiene il secondo versamento dopo la scadenza del primo",()=>{
    expect(stime(setup())).toEqual([["2026-11-16",20000],["2026-12-16",20000]]);
    expect(stime(setup(),"2026-11-18")).toEqual([["2026-12-16",20000]]);
  });
  it("scala un F24 parziale una sola volta tra le due fonti",()=>{
    const s=setup();
    const r={id:"f",anno:2026,mese:11,tributo_code:"1040",importo:75};
    s.f24Ritenute=[r]; s.taxes=[{...r,data_scadenza:"2026-12-16",tributo_descrizione:"ritenuta"}];
    expect(stime(s,"2026-11-18")).toEqual([["2026-12-16",12500]]);
  });
  it("non genera 1040 per contributi",()=>{
    const s=setup();s.receivedInvoices![0].ritenuta_tipo="RT03";expect(stime(s)).toEqual([]);
  });
});

it("ripartisce il netto residuo al centesimo senza attribuire una data", () => {
  const s = emptyForecastSources();
  const rata: NonNullable<ReceivedInvoiceRow["piano_pagamento"]>[number] = { scadenza: null, importo: null };
  s.receivedInvoices = [fattura({ netto_a_pagare: 100, piano_pagamento: [
    { ...rata, importo: 60, pagata_il: today }, rata, rata, rata,
  ] })];
  expect(uscite(s).map(m => m.cents)).toEqual([1334,1333,1333]);
  expect(buildForecastLedger(s,today).warnings.join()).toContain("senza scadenza certa");
});

it("segnala il piano a zero e la ritenuta incerta senza inventare rate", () => {
  const s = emptyForecastSources();
  const rata: NonNullable<ReceivedInvoiceRow["piano_pagamento"]>[number] = { scadenza: null, importo: 0 };
  s.receivedInvoices = [fattura({ ritenuta_importo: 100, piano_pagamento: [rata,rata] })];
  const result = buildForecastLedger(s,today);
  expect(result.movements.filter(m => m.id.startsWith("fattura-ricevuta:"))).toHaveLength(0);
  expect(result.warnings.join()).toContain("differiscono");
  expect(result.warnings.join()).toContain("Ritenuta con piano");
});

it("riconosce un netto copiato dal piano a zero anche se la somma coincide", () => {
  const s = emptyForecastSources();
  s.receivedInvoices = [fattura({ netto_a_pagare:0, totale_documento:850, piano_pagamento:[{scadenza:null,importo:0}] })];
  const result = buildForecastLedger(s,today);
  expect(result.warnings.join()).toContain("piano a zero con importo positivo");
  expect(result.movements.filter(m=>m.id.startsWith("fattura-ricevuta:"))).toHaveLength(0);
});

it("non genera una nuova uscita da una fattura negativa con rata positiva", () => {
  const s = emptyForecastSources();
  s.receivedInvoices = [fattura({ netto_a_pagare:50, totale_documento:-50, piano_pagamento:[{scadenza:today,importo:50}] })];
  const result = buildForecastLedger(s,today);
  expect(result.warnings.join()).toContain("totale negativo");
  expect(result.movements.filter(m=>m.id.startsWith("fattura-ricevuta:"))).toHaveLength(0);
});
