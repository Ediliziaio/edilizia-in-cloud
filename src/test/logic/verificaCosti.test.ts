import { contiQuotaCommessa } from "@/lib/orders/contiQuotaCommessa";
import { describe, it, expect } from "vitest";
import {
  avvisiCassa,
  controlloCosto,
  copertura,
  residuiPerCosto,
} from "@/lib/finance/verificaCosti";
import {
  buildForecastLedger,
  emptyForecastSources,
  type CostPaymentRow,
} from "@/lib/finance/forecastLedger";
import { matchCostsToBankTransactions } from "@/lib/costiBankMatch";
import type { UnifiedCost } from "@/lib/costsUtils";
const oggi = "2026-04-15";
const c = {
  id: "a",
  name: "Noleggio",
  category: "Noleggi",
  amount: 1000,
  vat_rate: 22,
  cost_type: "variable",
  is_paid: false,
  order_id: "a",
  due_date: "2026-04-20",
  supplierName: "Edilprova",
} as UnifiedCost;
const pagamento: CostPaymentRow = {
  cost_id: "a",
  entry_date: oggi,
  id: "p",
  direction: "uscita",
  amount: 400,
};
const rata = { ...pagamento, id: "saldo", amount: 820 };
function piano(pay: CostPaymentRow[], paid = false) {
  const s = emptyForecastSources();
  s.costs = [{ ...c, is_paid: paid, vat_rate: 22 }];
  s.costPayments = pay;
  return buildForecastLedger(s, oggi).movements;
}
describe("Verifica Finanza", () => {
  it("fattura, acconto, conferma ripetuta, saldo, storno", () => {
    const aperto = (pay: CostPaymentRow[], paid = false) =>
      residuiPerCosto(piano(pay, paid)).get("a")?.cents ?? 0;
    expect(aperto([])).toBe(122000);
    expect(aperto([pagamento])).toBe(82000);
    expect(aperto([pagamento, pagamento])).toBe(82000);
    expect(aperto([pagamento, rata], true)).toBe(0);
    expect(
      aperto([
        pagamento,
        rata,
        { ...rata, id: "s", reversal_of: "saldo", direction: "entrata" },
      ]),
    ).toBe(82000);
  });
  it("niente matching sul netto, sul lordo o sul centesimo diverso con un acconto", () => {
    const tx = [1000, 1220, 820, 820.01].map((x) => ({
      id: String(x),
      booking_date: c.due_date,
      amount: -x,
      description: "Edilprova",
    }));
    const m = matchCostsToBankTransactions([c], tx, new Map([["a", 82000]]));
    expect(m.map((r) => r.tx.id)).toEqual(["820"]);
    expect(m[0].strength).toBe("forte");
    expect(matchCostsToBankTransactions([c], tx, new Map())).toHaveLength(0);
    expect(
      matchCostsToBankTransactions(
        [c, { ...c, id: "b" }],
        tx,
        new Map([
          ["a", 82000],
          ["b", 82000],
        ]),
      )[0].strength,
    ).toBe("possibile");
  });
  it("non raddoppia le rate e tiene fuori i duplicati sospetti", () => {
    const x = piano([])[0];
    expect(
      residuiPerCosto([x, x, { ...x, id: "x", possibleDuplicate: true }]).get(
        "a",
      ),
    ).toMatchObject({ rate: 1, cents: 122000, stima: true });
  });
  it("mese di competenza, documento e scadenza distinti", () => {
    const fattura = {
      data_fattura: "2026-03-12",
      imponibile_totale: 1000,
      iva_totale: 160,
      totale_documento: 1160,
      detraibilita_percentuale: 50,
    };
    const f = controlloCosto({ ...c, fattura }, oggi);
    expect(f.data).toBe("2026-03-12");
    expect(f.iva).toBe(16000);
    expect(f.nonRecuperabile).toBe(8000);
    expect(
      controlloCosto({ ...c, fattura, mese_competenza: "2026-02-01" }, oggi)
        .data,
    ).toBe("2026-02-01");
    expect(controlloCosto({ ...c, vat_rate: null }, oggi).iva).toBeNull();
    expect(controlloCosto({ ...c, vat_rate: 0 }, oggi).iva).toBe(0);
  });
  it("separa magazzino, commesse e quota ancora da attribuire", () => {
    const x = controlloCosto(
      {
        ...c,
        order_id: null,
        quota_magazzino: 100,
        allocations: [
          { pct: 60, order_id: "a", importo: 600 },
          { pct: 20, order_id: "b", importo: 200 },
        ],
        ripartizione_categorie: [
          { categoria: "Materiali", importo: 700 },
          { categoria: "Trasporto", importo: 300 },
        ],
      },
      oggi,
    );
    expect(x).toMatchObject({
      diretto: 80000,
      magazzino: 10000,
      daAttribuire: 10000,
    });
    expect(x.avvisi).toContain("Verifica conti per destinazione");
  });
  it("segnala riparto e anno incoerenti", () => {
    const x = controlloCosto(
      {
        ...c,
        due_date: "2210-11-06",
        allocations: [{ pct: 120, order_id: "a" }],
      },
      oggi,
    );
    expect(x.avvisi).toEqual(
      expect.arrayContaining([
        "Riparto da correggere",
        "Anno scadenza da verificare",
      ]),
    );
    expect(x.diretto).toBe(0);
  });
  it("conserva il conto delle righe solo quando quadrano con la destinazione", () => {
    const f = {
      righe: [
        { numero_linea: 1, imponibile: 600 },
        { numero_linea: 2, imponibile: 100 },
        { numero_linea: 3, imponibile: 300 },
      ],
      conti_righe: { "1": "Materiali", "2": "Materiali", "3": "Trasporto" },
    };
    const q = { order_id: "a", pct: 60, righe: [1] };
    expect(contiQuotaCommessa([q], 600, f, null)).toEqual([
      { categoria: "Materiali", importo: 600 },
    ]);
    expect(contiQuotaCommessa([q], 650, f, null)).toBeNull();
    expect(contiQuotaCommessa([q, q], 600, f, null)).toBeNull();
  });
  it("nessun doppio addebito della struttura", () => {
    for (const t of [0, 20, 45]) {
      const x = copertura(
        { ricavi: 60000, costi_var: 42000, costi_fissi: 20000 },
        t,
      );
      expect(x.dopoStandard - x.differenza).toBe(-200000);
      expect(x.percentuale).toBe(90);
    }
    expect(
      copertura({ ricavi: 0, costi_var: 0, costi_fissi: 20000 }, 20).risultato,
    ).toBe(-2000000);
  });
  it("segnala liquidità negativa e dati non disponibili", () => {
    expect(avvisiCassa(null, null, null, 0, 0)[0]).toContain("assente");
    expect(avvisiCassa(100, -100, oggi, 1, 1)).toHaveLength(3);
  });
});
