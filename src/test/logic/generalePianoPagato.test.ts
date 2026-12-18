import { describe, expect, it } from "vitest";
import {
  applicaPagamenti, calcolaPianoEconomico, confrontoVoci, daPagareDi,
  type Incasso, type PagamentoRiga, type RigaReale, type VocePiano,
} from "@/lib/orders/generali/pianoConti";
import { leggiPagamenti } from "@/lib/orders/generali/pianoLettura";
import { totaliRigheFiltrate } from "@/lib/orders/generali/filtriGrafici";

/**
 * Piano economico: il PAGATO accanto al fatturato (18/12/2026, richiesta di URBAN VISION:
 * «voglio vedere il saldato, non solo il fatturato»). Il fatturato resta la base di «a finire» e
 * «stima finale»: uno sforamento si vede all'arrivo della fattura, non al bonifico.
 */

const voce = (p: Partial<VocePiano> & Pick<VocePiano, "id">): VocePiano => ({
  tipo: "costo", categoria: "costruzione", descrizione: "Voce", importo: 0, mese: null, durataMesi: 1,
  figliaId: null, categorieCosto: [], aFinire: null, nota: null, ordine: 0, origineId: null,
  ...p,
});

const riga = (p: Partial<RigaReale> & Pick<RigaReale, "id" | "importo">): RigaReale => ({
  fonte: "spesa", rifId: null, orderId: "f1", data: null, tipo: "costo", chiave: "materiali",
  categoria: null, descrizione: "Spesa", voceId: null,
  ...p,
});

const pagamento = (rigaId: string, importo: number, p: Partial<PagamentoRiga> = {}): PagamentoRiga => ({
  rigaId, fonte: "spesa", tipo: "costo", data: null, importo, ...p,
});

describe("da pagare", () => {
  it("è fatturato meno pagato, mai sotto zero", () => {
    expect(daPagareDi(1000, 400)).toBe(600);
    expect(daPagareDi(1000, 1000)).toBe(0);
    expect(daPagareDi(1000, 1200)).toBe(0);
    expect(daPagareDi(0.1 + 0.2, 0.1)).toBe(0.2);
  });
});

describe("il pagato sulle righe del reale", () => {
  it("pagato parziale: la riga porta quanto è uscito e la data dell'ultimo pagamento", () => {
    const { righe } = applicaPagamenti(
      [riga({ id: "spesa:a:f1", importo: 10_000 })],
      [pagamento("spesa:a:f1", 2_500, { data: "2026-10-05" }), pagamento("spesa:a:f1", 1_500, { data: "2026-11-20" })],
    );
    expect(righe[0]).toMatchObject({ pagato: 4_000, pagatoIl: "2026-11-20" });
  });

  it("un costo non risulta mai pagato più di quanto è fatturato, né sotto zero", () => {
    const { righe } = applicaPagamenti(
      [riga({ id: "a", importo: 1_000 }), riga({ id: "b", importo: 1_000 })],
      [pagamento("a", 1_300), pagamento("b", -50)],
    );
    expect(righe.map((r) => r.pagato)).toEqual([1_000, 0]);
  });

  it("senza un pagamento la riga è tutta da pagare", () => {
    const { righe } = applicaPagamenti([riga({ id: "a", importo: 800 })], []);
    expect(righe[0]).toMatchObject({ pagato: 0, pagatoIl: null });
  });

  it("ore, magazzino, rettifiche e interessi non hanno un pagamento da seguire: contano come pagati", () => {
    const { righe } = applicaPagamenti([
      riga({ id: "ore", fonte: "ore", importo: 3_000, data: "2026-09-30" }),
      riga({ id: "mag", fonte: "magazzino", importo: 700 }),
      riga({ id: "ret", fonte: "rettifica", importo: -120 }),
      riga({ id: "int", fonte: "debito", importo: 900 }),
      riga({ id: "sal", fonte: "sal_subappalto", importo: 5_000 }),
    ], []);
    expect(righe.map((r) => r.pagato)).toEqual([3_000, 700, -120, 900, 0]);
  });

  it("le caparre di un'unità non ancora rogitata sono anticipi: incassate, senza una riga", () => {
    const { righe, anticipi } = applicaPagamenti(
      [riga({ id: "rogito:u1:f1", fonte: "rogito", tipo: "ricavo", chiave: "ricavi", importo: 300_000 })],
      [
        pagamento("rogito:u1:f1", 300_000, { fonte: "rogito", tipo: "ricavo" }),
        pagamento("rogito:u2:f2", 20_000, { fonte: "rogito", tipo: "ricavo" }),
        // Un incasso di una fattura che il reale non conta non è un anticipo.
        pagamento("fattura:x:f1", 999, { fonte: "fattura", tipo: "ricavo" }),
      ],
    );
    expect(righe[0].pagato).toBe(300_000);
    expect(anticipi).toBe(20_000);
  });
});

describe("pagato e da pagare nel confronto", () => {
  const voci = [
    voce({ id: "ric", tipo: "ricavo", categoria: "vendite", descrizione: "Vendite", importo: 1_000_000, ordine: 1 }),
    voce({ id: "cos", descrizione: "Costruzione", importo: 500_000, ordine: 2 }),
    voce({ id: "ter", categoria: "terreno", descrizione: "Terreno", importo: 200_000, ordine: 3 }),
  ];

  it("pagato parziale: da pagare per voce e nei totali; a finire e stima restano sul fatturato", () => {
    const { righe } = applicaPagamenti([
      riga({ id: "a", importo: 100_000, voceId: "cos" }),
      riga({ id: "b", importo: 60_000, voceId: "cos" }),
      riga({ id: "c", importo: 210_000, voceId: "ter", chiave: "terreno" }),
    ], [pagamento("a", 100_000), pagamento("b", 15_000), pagamento("c", 210_000)]);
    const c = confrontoVoci(voci, righe);
    const cos = c.costi.find((r) => r.chiave === "cos")!;
    expect(cos).toMatchObject({ reale: 160_000, pagato: 115_000, daPagare: 45_000, aFinire: 340_000, stima: 500_000, scostamento: 0 });
    // Lo sforamento del terreno si vede perché la fattura è arrivata, pagata o no.
    expect(c.costi.find((r) => r.chiave === "ter")).toMatchObject({ reale: 210_000, pagato: 210_000, daPagare: 0, stima: 210_000, scostamento: 10_000 });
    expect(c.totali.costi).toMatchObject({ reale: 370_000, pagato: 325_000, daPagare: 45_000, stima: 710_000 });
  });

  it("senza pagamenti la stima non cambia: è la stessa di prima", () => {
    const righe = [riga({ id: "a", importo: 100_000, voceId: "cos" })];
    const senza = confrontoVoci(voci, righe);
    const con = confrontoVoci(voci, applicaPagamenti(righe, [pagamento("a", 100_000)]).righe);
    expect(con.totali.costi.stima).toBe(senza.totali.costi.stima);
    expect(con.totali.costi.aFinire).toBe(senza.totali.costi.aFinire);
    expect(con.totali.margine.scostamento).toBe(senza.totali.margine.scostamento);
    expect(senza.totali.costi).toMatchObject({ pagato: 0, daPagare: 100_000 });
  });

  it("nota di credito: riduce il fatturato della voce e quindi quello che resta da pagare", () => {
    const { righe } = applicaPagamenti([
      riga({ id: "fattura", importo: 10_000, voceId: "cos" }),
      riga({ id: "nc", importo: -2_000, voceId: "cos", descrizione: "Nota di credito" }),
    ], [pagamento("fattura", 5_000)]);
    const cos = confrontoVoci(voci, righe).costi.find((r) => r.chiave === "cos")!;
    expect(cos).toMatchObject({ reale: 8_000, pagato: 5_000, daPagare: 3_000 });
    // Saldata la differenza, non resta niente: la nota non si «paga».
    const saldata = applicaPagamenti(righe, [pagamento("fattura", 8_000)]).righe;
    expect(confrontoVoci(voci, saldata).costi.find((r) => r.chiave === "cos")).toMatchObject({ reale: 8_000, pagato: 8_000, daPagare: 0 });
  });

  it("nota di credito sui ricavi: incassato e da incassare seguono il fatturato netto", () => {
    const { righe } = applicaPagamenti([
      riga({ id: "f", fonte: "documento_fiscale", tipo: "ricavo", chiave: "ricavi", importo: 50_000, voceId: "ric" }),
      riga({ id: "n", fonte: "documento_fiscale", tipo: "ricavo", chiave: "ricavi", importo: -5_000, voceId: "ric" }),
    ], [pagamento("f", 30_000, { fonte: "documento_fiscale", tipo: "ricavo" })]);
    const c = confrontoVoci(voci, righe);
    expect(c.ricavi[0]).toMatchObject({ reale: 45_000, pagato: 30_000, daPagare: 15_000 });
    expect(c.totali.ricavi).toMatchObject({ reale: 45_000, pagato: 30_000, daPagare: 15_000 });
  });

  it("riga fuori piano: conta nel fatturato, nel pagato e nel da pagare", () => {
    const { righe } = applicaPagamenti(
      [riga({ id: "x", importo: 6_000, chiave: "imprevisti" })],
      [pagamento("x", 1_000)],
    );
    const c = confrontoVoci(voci, righe);
    const fuori = c.costi.find((r) => r.voce === null)!;
    expect(fuori).toMatchObject({ previsto: 0, reale: 6_000, pagato: 1_000, daPagare: 5_000, stima: 6_000, scostamento: 6_000 });
    expect(c.totali.costi).toMatchObject({ pagato: 1_000, daPagare: 5_000 });
  });

  it("una voce pagata oltre il fatturato non nasconde il debito di un'altra", () => {
    const { righe } = applicaPagamenti([
      riga({ id: "f1", fonte: "fattura", tipo: "ricavo", chiave: "ricavi", importo: 10_000, voceId: "ric" }),
      riga({ id: "f2", fonte: "fattura", tipo: "ricavo", chiave: "ricavi", importo: 4_000 }),
    ], [pagamento("f1", 12_000, { fonte: "fattura", tipo: "ricavo" })]);
    const c = confrontoVoci(voci, righe);
    expect(c.ricavi.find((r) => r.chiave === "ric")).toMatchObject({ pagato: 12_000, daPagare: 0 });
    expect(c.totali.ricavi).toMatchObject({ reale: 14_000, pagato: 12_000, daPagare: 4_000 });
  });

  it("margine: incassato meno pagato, e da incassare meno da pagare", () => {
    const { righe, anticipi } = applicaPagamenti([
      riga({ id: "f", fonte: "fattura", tipo: "ricavo", chiave: "ricavi", importo: 100_000, voceId: "ric" }),
      riga({ id: "a", importo: 40_000, voceId: "cos" }),
    ], [
      pagamento("f", 70_000, { fonte: "fattura", tipo: "ricavo" }),
      pagamento("a", 10_000),
      pagamento("rogito:u9:f9", 5_000, { fonte: "rogito", tipo: "ricavo" }),
    ]);
    const c = confrontoVoci(voci, righe, null, {}, anticipi);
    expect(c.anticipi).toBe(5_000);
    // Gli anticipi sono soldi entrati: stanno nel totale incassato, non in una voce.
    expect(c.totali.ricavi).toMatchObject({ pagato: 75_000, daPagare: 30_000 });
    expect(c.totali.margine).toMatchObject({ pagato: 65_000, daPagare: 0 });
  });

  it("i totali di un gruppo filtrato portano pagato e da pagare", () => {
    const { righe } = applicaPagamenti(
      [riga({ id: "a", importo: 100, voceId: "cos" }), riga({ id: "c", importo: 50, voceId: "ter" })],
      [pagamento("a", 30)],
    );
    expect(totaliRigheFiltrate(confrontoVoci(voci, righe).costi)).toMatchObject({ reale: 150, pagato: 30, daPagare: 120 });
  });
});

describe("il piano intero", () => {
  const base = {
    oggi: "2026-12-18", generaleId: "g", incassi: [] as Incasso[], figlie: [{ id: "f1", nome: "A1", importo: 0 }],
    voci: [voce({ id: "cos", descrizione: "Costruzione", importo: 500_000, mese: "2026-10", aFinire: 300_000 })],
    righe: [riga({ id: "a", importo: 100_000, voceId: "cos" })],
  };

  it("operazione chiusa: niente più a finire, la stima è il fatturato; il da pagare resta", () => {
    const p = calcolaPianoEconomico({ ...base, chiusa: true, pagamenti: [pagamento("a", 60_000)] });
    expect(p.pagatoNoto).toBe(true);
    expect(p.confronto.costi[0]).toMatchObject({ reale: 100_000, pagato: 60_000, daPagare: 40_000, aFinire: 0, stima: 100_000 });
    expect(p.confronto.totali.costi).toMatchObject({ stima: 100_000, pagato: 60_000, daPagare: 40_000 });
  });

  it("se il pagato non è arrivato lo dice, e i conti sul fatturato restano interi", () => {
    const p = calcolaPianoEconomico(base);
    expect(p.pagatoNoto).toBe(false);
    expect(p.confronto.costi[0]).toMatchObject({ reale: 100_000, aFinire: 300_000, stima: 400_000 });
  });

  it("lo scenario non tocca il pagato: cambia solo quello che manca", () => {
    const p = calcolaPianoEconomico({ ...base, pagamenti: [pagamento("a", 60_000)], scenario: { prezzoPct: 0, ritardoMesi: 0, costiPct: 10 } });
    expect(p.confrontoScenario!.totali.costi).toMatchObject({ pagato: 60_000, daPagare: 40_000, aFinire: 330_000 });
  });
});

describe("lettura dal database", () => {
  it("legge i pagamenti e scarta le righe senza id o senza importo", () => {
    expect(leggiPagamenti({ pagamenti: [
      { riga_id: "spesa:a:f1", fonte: "spesa", tipo: "costo", data: "2026-11-02", importo: "1200.50" },
      { riga_id: "rogito:u:f", fonte: "rogito", tipo: "ricavo", data: null, importo: 5000 },
      { riga_id: null, fonte: "spesa", tipo: "costo", importo: 1 },
      { riga_id: "x", fonte: "spesa", tipo: "costo", importo: null },
      { riga_id: "y", fonte: "spesa", tipo: "altro", importo: 3 },
    ] })).toEqual([
      { rigaId: "spesa:a:f1", fonte: "spesa", tipo: "costo", data: "2026-11-02", importo: 1200.5 },
      { rigaId: "rogito:u:f", fonte: "rogito", tipo: "ricavo", data: null, importo: 5000 },
    ]);
    expect(leggiPagamenti(null)).toEqual([]);
  });
});
