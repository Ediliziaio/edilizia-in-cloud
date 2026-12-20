import { describe, expect, it } from "vitest";
import { controllaBudget, DA_STIMARE } from "@/lib/orders/generali/budgetCompletezza";
import {
  riconciliaRiga,
  type FatturaFornitura,
  type RigaOrdinata,
} from "@/lib/orders/generali/controlloForniture";
import { cassaOperazione, pagamentiDaIntegrare, importiDocumentati } from "@/lib/orders/generali/cassaOperazione";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";
import { quotaCostoOperazione } from "@/lib/orders/generali/costiOperazione";
import { leggiReale } from "@/lib/orders/generali/pianoLettura";
import { csvReportMensile } from "@/lib/orders/generali/reportMensileCsv";
const ordine: RigaOrdinata = {
  id: "r1",
  purchase_order_id: "po",
  description: "Mattoni",
  quantity: 10,
  quantity_received: 6,
  unit_price: 100,
  discount_percent: 0,
  line_total: 1000,
};
const fattura: FatturaFornitura = {
  id: "f1",
  numero_fattura: "123",
  company_cost_id: "c",
  purchase_order_id: "po",
  tipo_documento: "TD01",
  imponibile_totale: 600,
  stato: "contabilizzata",
  updated_at: "2026-11-11",
  righe: [{ purchase_order_item_id: "r1", quantita: 6, prezzo_unitario: 100, prezzo_totale: 600 }],
};
describe("Controlli della generale", () => {
  it("esporta anche scostamenti negativi come numeri per Excel italiano, proteggendo i testi da formule", () => {
    const csv = csvReportMensile([
      ["Società", "=1+1"],
      ["Scostamento", -1234.5],
    ]);
    expect(csv).toContain("Scostamento;-1234,5");
    expect(csv).not.toContain("Società;=1+1");
    expect(csv.startsWith("\ufeff")).toBe(true);
  });
  it("il piano non trasforma interessi futuri o ancora da confermare in costi reali", () => {
    const base = { order_id: "g", tipo: "costo", fonte: "debito", importo: 100 };
    const r = leggiReale({
      oggi: "2026-11-11",
      righe: [
        { ...base, id: "vero", data: "2026-11-01" },
        { ...base, id: "futuro", data: "2026-12-01" },
        { ...base, id: "previsto", data: "2026-11-01", descrizione: "[EIC:MOVIMENTO_PREVISTO]" },
      ],
    });
    expect(r.righe.map((r) => r.id)).toEqual(["vero"]);
  });
  it("consolida le quote della generale e delle sue unità senza duplicare il costo", () => {
    const c = {
      id: "c",
      order_id: "generale",
      allocations: [
        { order_id: "generale", pct: 30 },
        { order_id: "unita", pct: 40 },
        { order_id: "altro-cantiere", pct: 30 },
      ],
    };
    expect(quotaCostoOperazione(c, ["generale", "unita"])).toBe(0.7);
    expect(quotaCostoOperazione({ ...c, allocations: null }, ["generale", "unita"])).toBe(1);
  });
  it("non duplica consegne registrate e fatture raggiunte da più legami", () => {
    const d = {
      id: "d1",
      ddt_ricezione_id: "ddt",
      purchase_order_item_id: "r1",
      quantita: 6,
      prezzo_unitario: 100,
      importo: 600,
    };
    expect(riconciliaRiga(ordine, [d, d], [fattura, fattura])).toMatchObject({
      ricevuta: 6,
      impegnato: 1000,
      maturato: 600,
      fatturato: 600,
      daFatturare: 0,
      avvisi: [],
    });
  });
  it("espone quantità e prezzi difformi e non inventa prezzi mancanti", () => {
    expect(
      riconciliaRiga(
        ordine,
        [],
        [
          {
            ...fattura,
            righe: [
              { purchase_order_item_id: "r1", quantita: 12, prezzo_unitario: 110, prezzo_totale: 1320 },
            ],
          },
        ],
      ).avvisi,
    ).toHaveLength(2);
    expect(riconciliaRiga({ ...ordine, price_pending: true }, [], []).maturato).toBeNull();
  });
  it("le note di credito riducono il fatturato senza sommare il DDT ai costi", () => {
    const nc = {
      ...fattura,
      id: "nc",
      tipo_documento: "TD04",
      righe: [{ purchase_order_item_id: "r1", quantita: 1, prezzo_unitario: 100, prezzo_totale: 100 }],
    };
    expect(riconciliaRiga(ordine, [], [fattura, nc])).toMatchObject({
      fatturato: 500,
      qFatturata: 5,
      daFatturare: 100,
    });
  });
  it("blocca stime e mesi mancanti, accettando gli zeri confermati", () => {
    const voce = { descrizione: "Costruzione", importo: 0, mese: null as string | null, nota: DA_STIMARE };
    expect(controllaBudget([voce]).completo).toBe(false);
    expect(
      controllaBudget([
        { ...voce, nota: "Zero confermato" },
        { descrizione: "Ricavi", importo: 100, mese: "2026-12", nota: null },
      ]).completo,
    ).toBe(true);
    expect(controllaBudget([{ ...voce, nota: null }]).completo).toBe(false);
    expect(controllaBudget([{ ...voce, importo: 100, nota: null }]).completo).toBe(false);
    expect(controllaBudget([{ ...voce, importo: 100, mese: "2026-12", nota: null }]).completo).toBe(true);
  });
  it("esclude gli storni, separa il capitale dai costi e non genera cassa dagli accolli", () => {
    const base = {
      entry_date: "2026-11-01",
      amount: 122,
      direction: "uscita",
      category: "materiali",
      notes: null as string | null,
      reversal_of: null as string | null,
    };
    const c = cassaOperazione({
      oggi: "2026-11-11",
      registrati: [
        { ...base, id: "p1" },
        { ...base, id: "p2" },
        { ...base, id: "storno", reversal_of: "p2", direction: "entrata" },
      ],
      previsti: [],
      movimenti: [
        { id: "m1", fonteId: "socio", tipo: "versamento", data: "2026-11-02", importo: 1000, nota: null },
        { id: "m2", fonteId: "socio", tipo: "rimborso", data: "2026-11-03", importo: 200, nota: null },
        { id: "m3", fonteId: "banca", tipo: "accollo", data: "2026-11-03", importo: 500, nota: null },
      ],
    });
    expect(c.righe[0]).toMatchObject({
      pagato: 12200,
      incassato: 0,
      versato: 100000,
      rimborsato: 20000,
      oneriFinanziari: 0,
    });
  });
  it("il ritardo sposta soltanto gli incassi e segnala i documenti incompleti", () => {
    const m: ForecastMovement = {
      id: "inc",
      description: "Rogito",
      counterparty: "Acquirente",
      category: "clienti",
      direction: "in",
      cents: 122000,
      date: "2026-12-01",
      source: "rata",
      href: "",
      estimated: false,
    };
    const c = cassaOperazione({
      oggi: "2026-11-11",
      registrati: [],
      movimenti: [],
      ritardoMesi: 2,
      previsti: [
        m,
        { ...m, id: "pag", direction: "out" },
        { ...m, id: "no-data", date: null },
        { ...m, id: "doppio", possibleDuplicate: true },
      ],
    });
    expect(c.righe.map((r) => [r.mese, r.entrateAttese, r.usciteAttese])).toEqual([
      ["2026-12", 0, 122000],
      ["2027-02", 122000, 0],
    ]);
    expect(c).toMatchObject({ senzaData: 1, daRiconciliare: 1, fabbisogno: 122000 });
  });
});

it("riduce il residuo solo per la quota di fattura abbinata e considera note di credito", () => {
  expect(riconciliaRiga(ordine, [], [fattura, fattura]).residuoOrdine).toBe(400);
  expect(riconciliaRiga(ordine, [], [fattura, { ...fattura, id: "nota", tipo_documento: "TD04" }]).residuoOrdine).toBe(1000);
  expect(riconciliaRiga(ordine, [], [fattura, { ...fattura, id: "extra" }]).residuoOrdine).toBe(0);
});

it("una sola uscita senza legame non assorbe due fatture gemelle, una di un'altra unità o uno storno", () => {
  const a = { id: "a", order_id: "u", amount: 100, vat_rate: 22, paid_date: "2026-01-01", is_paid: true, allocations: [] as never[] };
  const b = { ...a, id: "b" };
  const r = { id: "p", order_id: "u", entry_date: a.paid_date, amount: 122, direction: "uscita", category: "", notes: null as string | null, reversal_of: null as string | null, cost_id: null as string | null };
  expect(pagamentiDaIntegrare([a, b], [r, r])).toMatchObject({ presunti: 1, aggiunte: [{ amount: 122 }] });
  expect(pagamentiDaIntegrare([a], [{ ...r, order_id: "altra" }]).aggiunte).toHaveLength(1);
  expect(pagamentiDaIntegrare([a], [r, { ...r, id: "s", reversal_of: r.id }]).aggiunte).toHaveLength(1);
  expect(pagamentiDaIntegrare([a, b], [{ ...r, cost_id: a.id }])).toMatchObject({ presunti: 0, aggiunte: [{ cost_id: b.id }] });
});

it("per le fatture miste usa il netto documentato e preserva i movimenti effettivi", () => {
  const c = { id:"x", order_id:"g", amount:62256.19, vat_rate:1, is_paid:true, paid_date:"2026-10-10", allocations:[] as never[] };
  const doc = { company_cost_id:"x", imponibile_totale:62256.19, iva_totale:481.97, totale_documento:62738.16, netto_a_pagare:62300, tipo_documento:"TD01" };
  const dati = importiDocumentati([c],[doc]);
  expect(dati.trattenute).toBe(1);
  expect(dati.riepilogo).toEqual({ documenti:1, iva:481.97, aperti:0, daPagare:0 });
  expect(importiDocumentati([{...c, is_paid:false}], [doc]).riepilogo.daPagare).toBe(62300);
  expect(pagamentiDaIntegrare([c],[],dati.importi).aggiunte[0].amount).toBe(62300);
  const pagamento = { id:"p", order_id:"g", cost_id:"x", entry_date:c.paid_date, amount:100, direction:"uscita", category:"", notes:null as string|null, reversal_of:null as string|null };
  expect(pagamentiDaIntegrare([c],[pagamento],dati.importi).aggiunte).toHaveLength(0);
  expect(importiDocumentati([c],[doc,doc]).incerti).toBe(1);
  expect(importiDocumentati([c],[{...doc,imponibile_totale:10}]).importi.size).toBe(0);
  expect(importiDocumentati([c],[{...doc,tipo_documento:"TD04"}]).importi.size).toBe(0);
});
