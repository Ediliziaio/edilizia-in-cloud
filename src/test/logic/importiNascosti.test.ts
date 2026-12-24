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
import { fontiNonLette, letturaCompleta } from "@/lib/finance/caricaPrevisionale";
import { statoScadenza } from "@/lib/finance/collegamentiFinanza";
import { tempoScadenza } from "@/lib/finance/dettaglioScadenza";
import type { ForecastMovement } from "@/lib/finance/forecastLedger";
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
