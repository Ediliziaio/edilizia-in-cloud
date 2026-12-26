/**
 * Gli importi che il database manda vuoti a chi non ha «Importi di vendita» (24/12/2026).
 *
 * Una regola sola in tutti i conti: vuoto resta vuoto. Mai zero («non hai venduto niente»), mai un totale
 * fatto con le sole cifre visibili («hai venduto questo»). Righe, conteggi e date restano.
 */
import { describe, expect, it } from "vitest";
import type { Scadenza } from "@/hooks/useScadenzario";
import { importiNascosti } from "@/components/dashboardBuilder/formatValue";
import { scadutoPerEta, scadutoRate } from "@/hooks/useCruscottoData";
import { rateConResiduo, totaleDaIncassare, type SchedaCliente } from "@/lib/clienti/schedaCliente";
import { soldiInArrivo } from "@/lib/cruscotto/soldiInArrivo";
import { conRigheNascoste, fontiNonLette, letturaCompleta, type ForecastDataset } from "@/lib/finance/caricaPrevisionale";
import { statoScadenza } from "@/lib/finance/collegamentiFinanza";
import { tempoScadenza } from "@/lib/finance/dettaglioScadenza";
import { buildForecastLedger, emptyForecastSources, forecastExportRows, meanCollectionDelay, projectForecast, type ForecastMovement, type InvoiceRow } from "@/lib/finance/forecastLedger";
import { incassiPerSettimana } from "@/lib/finance/incassiSettimanali";
import { incassiScaduti } from "@/lib/finance/incassiScaduti";
import { calcolaRiepilogo, type RigaRiepilogo } from "@/lib/finance/riepilogoPeriodoScadenzario";
import { saldoNettoAtteso } from "@/lib/finance/settimanaScadenzario";
import { riservato } from "@/lib/indicatoriGuida";
import { importoVisibile, sommaVisibile } from "@/lib/numberUtils";
import { calcolaTotali, costruisciRighe, eur, righeCsv, vociTotale } from "@/lib/scadenzario/esportaScadenzario";

const OGGI = "2026-12-24";

describe("vuoto non è zero", () => {
  it("un importo vuoto resta vuoto, uno zero vero resta zero", () => {
    expect([null, undefined, 0, "0", "12.5", 7].map(importoVisibile)).toEqual([null, null, 0, 0, 12.5, 7]);
  });

  it("una somma con una cifra nascosta non è una somma parziale", () => {
    expect(sommaVisibile([10, null, 5])).toBeNull();
    expect(sommaVisibile([10, 5])).toBe(15);
    expect(sommaVisibile([])).toBe(0);
  });

  it("un indicatore riservato non è un dato da inserire", () => {
    expect(riservato()).toEqual({ valore: null, stato: "nd", riservato: true });
  });
});

describe("Cruscotto: scaduto e soldi in arrivo", () => {
  const rata = (amount: number | null, expected_date: string | null, finanziamento = false) => ({ amount, expected_date, finanziamento });

  it("dice quante rate sono scadute, non quanto", () => {
    expect(scadutoRate([rata(null, "2026-12-01"), rata(null, "2027-01-10"), rata(null, null), rata(null, "2026-11-01", true)], OGGI))
      .toEqual({ importo: null, quante: 1 });
    expect(scadutoRate([rata(100, "2026-12-01"), rata(40, "2027-01-10")], OGGI)).toEqual({ importo: 100, quante: 1 });
    // le rate senza importo non inventano una fascia di ritardo
    expect(scadutoPerEta([rata(null, "2026-01-01")], OGGI).fasce.every((f) => f.importo === 0)).toBe(true);
  });

  it("senza le rate mostra solo quello che esce", () => {
    const uscita = { id: "u", date: "2026-12-30", cents: 30_000, direction: "expense", label: "Fornitore", source: "x" } as unknown as ForecastMovement;
    const dati = { movements: [uscita], today: OGGI, opening: { cents: 100_000 } };
    const visti = soldiInArrivo(dati), nascosti = soldiInArrivo({ ...dati, importiNascosti: true });
    expect(visti.every((c) => typeof c.entrate === "number")).toBe(true);
    expect(nascosti.map((c) => [c.entrate, c.resta, c.saldo])).toEqual(visti.map((): null[] => [null, null, null]));
    expect(nascosti.map((c) => c.uscite)).toEqual(visti.map((c) => c.uscite));
  });

  it("una fonte vuota per permesso non si rilegge, una caduta sì", () => {
    expect(fontiNonLette({ issues: ["Rate da incassare", "Rate delle commesse", "Banche"], importiNascosti: true })).toEqual(["Banche"]);
    expect(letturaCompleta({ issues: ["Incassi delle rate"], importiNascosti: true })).toBe(true);
    // la stessa fonte, a chi gli importi li vede, è una lettura fallita
    expect(letturaCompleta({ issues: ["Incassi delle rate"] })).toBe(false);
  });

  it("un widget con sole voci senza numero non è «nessun dato»", () => {
    const voce = (value: number | null) => ({ key: "a", label: "Rossi", value });
    expect(importiNascosti([voce(null), voce(null)])).toBe(true);
    expect(importiNascosti([voce(null), voce(3)])).toBe(false);
    expect(importiNascosti([])).toBe(false);
  });
});

describe("Previsionale: a chi non vede gli importi manca la cifra, non la riga", () => {
  /** Le stesse fonti, con l'importo vero o vuoto. Resta visibile la fattura f2, che non è una rata. */
  const registro = (cifra: (euro: number) => number | null) => {
    const rata = (id: string, expected_date: string | null, is_paid = false) => ({ id, order_id: "o1", amount: cifra(100), expected_date, is_paid });
    const fattura = (id: string, order_id: string): InvoiceRow => ({ id, order_id, total: 300, paid_amount: 0, due_date: "2026-12-05", status: "inviata", document_type: "fattura" });
    return buildForecastLedger({
      ...emptyForecastSources(),
      orders: [{ id: "o1", order_code: "ORD-1", client_name: "Marco Bianchi" }, { id: "o2", order_code: "ORD-2", client_name: "Anna Verdi" }],
      installments: [rata("scaduta", "2026-12-01"), rata("futura", "2027-01-10"), rata("senza-data", null), rata("pagata", "2026-11-01", true)],
      rateDaIncassare: [
        { id: "scaduta", order_id: "o1", amount: cifra(1000), expected_date: "2026-12-01" },
        { id: "futura", order_id: "o1", amount: cifra(500), expected_date: "2027-01-10" },
        { id: "senza-data", order_id: "o1", amount: cifra(200), expected_date: null },
      ],
      incassiRate: [{ order_id: "o1", installment_id: "pagata", data: "2026-11-20", importo: cifra(800) }],
      invoices: [fattura("f1", "o1"), fattura("f2", "o2")],
    }, OGGI);
  };
  const intero = (d: ReturnType<typeof registro>) => conRigheNascoste(d as ForecastDataset);
  const visto = registro((euro) => euro), nascosto = registro(() => null), tutto = intero(nascosto);
  const senzaCifra = (righe: ForecastMovement[]) => righe.map((m) => [m.id, m.date, m.expectedDate, m.orderLabel, !!m.possibleDuplicate]).sort();

  it("stesse righe, stesse date, stessi possibili doppioni; chi vede gli importi non ha righe a parte", () => {
    expect(visto.nascosti).toBeUndefined();
    expect(intero(visto)).toBe(visto);
    expect(visto.movements).toHaveLength(5);
    expect(senzaCifra(tutto.movements)).toEqual(senzaCifra(visto.movements));
    expect(senzaCifra(tutto.collected)).toEqual(senzaCifra(visto.collected));
    // la fattura f1 resta «da verificare»: la commessa ha rate aperte, anche se non si vede quanto
    expect(tutto.movements.filter((m) => m.possibleDuplicate).map((m) => m.id)).toEqual(["fattura:f1"]);
  });

  it("chi somma i movimenti non trova una rata a zero", () => {
    expect(nascosto.movements.concat(nascosto.collected).map((m) => [m.id, m.cents])).toEqual([["fattura:f1", 30_000], ["fattura:f2", 30_000]]);
    const aParte = nascosto.nascosti!.movements.concat(nascosto.nascosti!.collected);
    expect(aParte.map((m) => [m.cents, m.importoNascosto])).toEqual(aParte.map(() => [0, true]));
    expect(JSON.stringify(aParte)).not.toMatch(/EUR|€/);
  });

  it("scaduti, senza data, settimane e ritardo medio sono quelli di tutti", () => {
    expect(incassiScaduti(tutto.movements, OGGI)).toHaveLength(2);
    expect(incassiScaduti(visto.movements, OGGI)).toHaveLength(2);
    expect(meanCollectionDelay(tutto.collected, OGGI)).toEqual({ days: 19, samples: 1 });
    expect(meanCollectionDelay(visto.collected, OGGI)).toEqual({ days: 19, samples: 1 });
    const settimane = (d: ForecastDataset) => {
      const s = incassiPerSettimana(d.movements, OGGI);
      return [s.scaduto, ...s.settimane, s.piuAvanti, s.senzaData, s.daControllare].map((g) => g.righe.length);
    };
    expect(settimane(tutto)).toEqual(settimane(intero(visto)));
    expect(settimane(tutto).reduce((a, b) => a + b)).toBe(5);
  });

  it("nel piano esportato la cella è vuota, non 0,00", () => {
    const scenario = { delayDays: 0, includeEstimates: true, includeOverdueIncome: true, includeOverdueExpense: false };
    const righe = forecastExportRows(projectForecast(tutto.movements, null, OGGI, 90, 0, scenario), null, 0, scenario);
    expect(righe).toHaveLength(5);
    expect(righe.filter((r) => r.importo === "")).toHaveLength(3);
    expect(righe.map((r) => r.importo)).not.toContain("0.00");
  });
});

describe("Scadenzario", () => {
  const r = (o: Partial<RigaRiepilogo>): RigaRiepilogo => ({ direction: "uscita", amount: 100, paid_amount: 0, status: "da_pagare", due_date: "2026-12-30", ...o });
  const righe = [
    r({ id: "1", direction: "entrata", amount: null, due_date: "2026-12-10" }),
    r({ id: "2", direction: "entrata", amount: null }),
    r({ id: "3", direction: "entrata", amount: null, status: "pagata" }),
    r({ id: "4", direction: "entrata", amount: 500 }),
    r({ id: "5", amount: 80 }),
  ];
  const x = calcolaRiepilogo(righe, { oggi: OGGI, inizioPeriodo: "2026-12-01", righeArretrato: [r({ direction: "entrata", amount: null, due_date: "2026-11-02" }), r({ amount: 30, due_date: "2026-11-02" })] });

  it("le rate nascoste si contano, i totali che le comprendono mancano", () => {
    expect(x.entrate.totale).toEqual({ n: 4, importo: null });
    expect(x.entrate.aperto).toEqual({ n: 3, importo: null });
    expect(x.entrate.scaduto).toEqual({ n: 1, importo: null });
    expect(x.linguette).toMatchObject({ aperte: 4, da_incassare: 3, da_pagare: 1, scadute: 1, pagate: 1 });
    expect(x.arretrato).toEqual({ entrate: { n: 1, importo: null }, uscite: { n: 1, importo: 30 } });
    expect(saldoNettoAtteso(x)).toBeNull();
  });

  it("quello che esce resta com'era", () => {
    expect(x.uscite.totale).toEqual({ n: 1, importo: 80 });
    expect(x.uscite.aperto).toEqual({ n: 1, importo: 80 });
  });

  it("una rata nascosta è aperta o scaduta, mai «Incassata»", () => {
    const rata = { direction: "entrata" as const, status: "da_pagare", amount: null as number | null, paid_amount: 0, paid_date: null as string | null };
    expect(statoScadenza({ ...rata, due_date: "2026-12-10" }, OGGI)).toMatchObject({ label: "Scaduta", giorniRitardo: 14 });
    expect(statoScadenza({ ...rata, due_date: "2027-01-10" }, OGGI).tono).not.toBe("ok");
    expect(tempoScadenza({ ...rata, due_date: "2026-12-10" }, OGGI).testo).not.toMatch(/Incassata/);
    expect(statoScadenza({ ...rata, amount: 0, due_date: "2026-12-10" }, OGGI).label).toBe("Incassata");
  });

  it("nei file esportati la cella è vuota e i totali sono «—»", () => {
    const scadenza = (o: Record<string, unknown>) => ({ id: "s", company_id: "c", tipo: "incasso_cliente", direction: "entrata", description: "x", amount: null, due_date: "2026-12-30", status: "da_pagare", paid_amount: 0, payment_method: "bonifico", ...o }) as unknown as Scadenza;
    const file = costruisciRighe([scadenza({}), scadenza({ amount: 500 }), scadenza({ direction: "uscita", tipo: "pagamento_fornitore", amount: 80 })], OGGI);
    expect(file.map((f) => [f.importo, f.residuo])).toEqual([[null, null], [500, 500], [80, 80]]);
    const totali = calcolaTotali(file);
    expect(totali).toEqual({ incassi: null, pagamenti: 80, saldo: null, incassiResiduo: null, pagamentiResiduo: 80, saldoResiduo: null });
    expect(vociTotale(totali, "Totale").map((v) => eur(v[1]))).toEqual(["—", expect.stringContaining("80,00"), "—"]);
    expect(righeCsv(file, ["importo", "residuo"]).map((c) => c.importo)).toEqual(["", "500", "80"]);
  });
});

describe("Scheda del cliente", () => {
  const scheda = (residuo: number | null): SchedaCliente => ({
    ordini: [{ id: "o1", order_code: "ORD-1", description: null, total_amount: null, created_at: "2026-01-01", current_status_id: null, order_statuses: null }],
    anagrafica: null, fatture: [], preventivi: [], ticket: [], interventi: [], appuntamenti: [],
    rate: [
      { id: "r1", order_id: "o1", label: "Acconto", tipo: "standard", importo: null, is_paid: false, paid_date: null, expected_date: "2026-11-01" },
      { id: "r2", order_id: "o1", label: "Saldo", tipo: "standard", importo: null, is_paid: true, paid_date: "2026-10-01", expected_date: "2026-10-01" },
    ],
    da_incassare: [
      { id: "r1", order_id: "o1", residuo, expected_date: "2026-11-01", finanziamento: false },
      { id: "non-pianificato-o1", order_id: "o1", residuo, expected_date: null, finanziamento: false },
    ],
  }) as unknown as SchedaCliente;

  it("la rata aperta si dice scaduta senza dire quanto; il totale manca", () => {
    const righe = rateConResiduo(scheda(null), OGGI);
    expect(righe.find((x) => x.id === "r1")).toMatchObject({ residuo: null, pagata: false, scaduta: true });
    expect(righe.find((x) => x.id === "r2")).toMatchObject({ residuo: 0, pagata: true, scaduta: false });
    expect(righe.find((x) => x.id === "non-pianificato-o1")).toMatchObject({ importo: null, residuo: null, pagata: false });
    expect(totaleDaIncassare(scheda(null), OGGI)).toBeNull();
    expect(totaleDaIncassare(scheda(100), OGGI)).toEqual({ totale: 200, scaduto: 100 });
  });
});
