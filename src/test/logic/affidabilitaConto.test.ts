// @vitest-environment node
// «Cosa manca perché i numeri del conto economico siano veri»: un controllo alla volta.
import { describe, expect, it } from "vitest";
import {
  affidabilitaConto, oreRapportino, quotaDellaCommessa, quoteRipartizione,
  type CostoAffidabilita, type DatiAffidabilita, type FatturaFornitoreAffidabilita,
} from "@/lib/orders/affidabilitaConto";

const COMMESSA = "commessa-a";
const ALTRA = "commessa-b";

const costo = (over: Partial<CostoAffidabilita> = {}): CostoAffidabilita => ({
  id: "c1", order_id: COMMESSA, amount: 1000, allocations: [], purchase_order_id: null, order_external_team_id: null,
  conto_generale_id: "conto-1", category: null, order_work_phase_id: "fase-1", annullato_il: null, ...over,
});

const fattura = (over: Partial<FatturaFornitoreAffidabilita> = {}): FatturaFornitoreAffidabilita => ({
  id: "f1", fornitore_id: "forn-1", imponibile_totale: 553, tipo_documento: "TD01", stato: "letta",
  purchase_order_id: null, quoteOrdini: 0, protocollo_commessa_id: null, protocollo_spese_generali: false, costo: null, ...over,
});

/** Una commessa a fasi dove tutto è a posto. */
const pulita = (over: Partial<DatiAffidabilita> = {}): DatiAffidabilita => ({
  orderId: COMMESSA,
  lavoraAFasi: true,
  costi: [costo()],
  ordini: [{ id: "oda-1", status: "ricevuto", subtotal: 2000, supplier_id: "forn-1", fatturato: true }],
  fattureFornitore: [fattura({ purchase_order_id: "oda-1" })],
  ore: [{ id: "p1", origine: "assegnazione", ore: 8, costo: 240 }],
  subappalti: [{ origine_tipo: "subappalto", origine_id: "contr-1", contratto: 28000, maturato_lordo: 5000 }],
  lavorazioni: [{ id: "fase-1", costoPrevisto: 3000, costoIncompleto: false, venduto: 5000 }],
  ...over,
});

const solo = (dati: DatiAffidabilita, codice: string) => {
  const esito = affidabilitaConto(dati);
  expect(esito.controlli.map((k) => k.codice)).toEqual([codice]);
  return { esito, controllo: esito.controlli[0] };
};

describe("tutto a posto", () => {
  it("nessun controllo fallito: numeri completi", () => {
    expect(affidabilitaConto(pulita())).toEqual({
      controlli: [], daSistemare: 0, inDubbio: 0, inDubbioPerDifetto: false, nonControllati: [], completo: true,
    });
  });

  it("una commessa vuota è completa: niente da controllare non è un errore", () => {
    const esito = affidabilitaConto({ orderId: COMMESSA, lavoraAFasi: false, costi: [], ordini: [], fattureFornitore: [], ore: [], subappalti: [], lavorazioni: [] });
    expect(esito.completo).toBe(true);
  });

  it("una fonte non letta non fa dire «completi»", () => {
    const esito = affidabilitaConto(pulita({ ore: null, subappalti: null }));
    expect(esito.controlli).toEqual([]);
    expect(esito.nonControllati).toEqual(["ore_senza_costo", "subappalto_senza_maturato"]);
    expect(esito.completo).toBe(false);
  });

  it("senza i costi restano non controllati conto, fase e ripartizione", () => {
    expect(affidabilitaConto(pulita({ costi: null })).nonControllati).toEqual(["ripartizione_non_100", "costi_senza_conto", "costi_senza_fase"]);
    expect(affidabilitaConto(pulita({ costi: null, lavoraAFasi: false, lavorazioni: [] })).nonControllati).toEqual(["ripartizione_non_100", "costi_senza_conto"]);
  });
});

describe("costi senza conto di costo", () => {
  it("conta la quota della commessa, non cambia il margine", () => {
    const { esito, controllo } = solo(pulita({ costi: [costo(), costo({ id: "c2", amount: 300, conto_generale_id: null })] }), "costi_senza_conto");
    expect(controllo).toMatchObject({ gravita: "dettaglio", righe: 1, importo: 300, ids: ["c2"], tipoRighe: "costo", parametri: { n: 1 } });
    expect(controllo.frase).toBe("{n} costo senza conto di costo");
    expect(esito.inDubbio).toBe(0);
  });

  it("la categoria storica vale come conto, «altro» no", () => {
    expect(affidabilitaConto(pulita({ costi: [costo({ conto_generale_id: null, category: "Materiali" })] })).controlli).toEqual([]);
    solo(pulita({ costi: [costo({ conto_generale_id: null, category: " Altro " })] }), "costi_senza_conto");
  });

  it("i costi annullati non contano", () => {
    expect(affidabilitaConto(pulita({ costi: [costo({ conto_generale_id: null, annullato_il: "2026-12-01" })] })).controlli).toEqual([]);
  });
});

describe("costi senza fase", () => {
  it("solo quando la commessa lavora a fasi", () => {
    const costi = [costo({ order_work_phase_id: null }), costo({ id: "c2", amount: 500, order_work_phase_id: null })];
    const { controllo } = solo(pulita({ costi }), "costi_senza_fase");
    expect(controllo).toMatchObject({ gravita: "dettaglio", righe: 2, importo: 1500, ids: ["c1", "c2"] });
    expect(controllo.frase).toBe("{n} costi senza fase di lavoro");
    expect(affidabilitaConto(pulita({ costi, lavoraAFasi: false, lavorazioni: [] })).controlli).toEqual([]);
  });
});

describe("costi ripartiti", () => {
  it("un costo diviso 60/40 su due commesse è a posto, e qui pesa per la sua quota", () => {
    const diviso = costo({ order_id: null, amount: 1000, allocations: [{ order_id: COMMESSA, pct: 60 }, { order_id: ALTRA, pct: "40" }] });
    expect(quotaDellaCommessa(diviso, COMMESSA)).toBe(600);
    expect(quotaDellaCommessa(diviso, ALTRA)).toBe(400);
    expect(affidabilitaConto(pulita({ costi: [diviso] })).controlli).toEqual([]);
    // Senza conto: in dubbio c'è solo la parte di questa commessa.
    const { controllo } = solo(pulita({ costi: [{ ...diviso, conto_generale_id: null }] }), "costi_senza_conto");
    expect(controllo.importo).toBe(600);
  });

  it("60 + 30 non fa 100: il 10% che manca è in dubbio e cambia il margine", () => {
    const storto = costo({ order_id: null, amount: 1000, allocations: [{ order_id: COMMESSA, pct: 60 }, { order_id: ALTRA, pct: 30 }] });
    const { esito, controllo } = solo(pulita({ costi: [storto] }), "ripartizione_non_100");
    expect(controllo).toMatchObject({ gravita: "margine", righe: 1, importo: 100, ids: ["c1"] });
    expect(esito.inDubbio).toBe(100);
  });

  it("anche oltre 100, e una percentuale non numerica vale zero", () => {
    const troppo = costo({ amount: 200, allocations: [{ order_id: COMMESSA, pct: 70 }, { order_id: ALTRA, pct: 50 }] });
    expect(solo(pulita({ costi: [troppo] }), "ripartizione_non_100").controllo.importo).toBe(40);
    expect(quoteRipartizione([{ order_id: COMMESSA, pct: "abc" }, null])).toEqual([{ order_id: COMMESSA, pct: 0 }, { order_id: null, pct: 0 }]);
  });

  it("la ripartizione sbagliata di un costo che non tocca questa commessa non la riguarda", () => {
    const altrove = costo({ order_id: null, allocations: [{ order_id: ALTRA, pct: 50 }] });
    expect(affidabilitaConto(pulita({ costi: [altrove] })).controlli).toEqual([]);
  });
});

describe("ordini d'acquisto ricevuti senza fattura", () => {
  it("ricevuti e parziali senza fattura; bozze e inviati no", () => {
    const { controllo } = solo(pulita({
      ordini: [
        { id: "oda-1", status: "ricevuto", subtotal: 1400, supplier_id: "forn-1", fatturato: false },
        { id: "oda-2", status: "parziale", subtotal: 600, supplier_id: "forn-1", fatturato: false },
        { id: "oda-3", status: "ricevuto", subtotal: 900, supplier_id: "forn-1", fatturato: true },
        { id: "oda-4", status: "inviato", subtotal: 5000, supplier_id: "forn-1", fatturato: false },
        { id: "oda-5", status: "bozza", subtotal: 5000, supplier_id: "forn-1", fatturato: false },
      ],
      fattureFornitore: [],
    }), "oda_ricevuti_senza_fattura");
    expect(controllo).toMatchObject({ gravita: "dettaglio", righe: 2, importo: 2000, ids: ["oda-1", "oda-2"], tipoRighe: "ordine_acquisto" });
  });
});

describe("fatture del fornitore non collegate", () => {
  it("fornitore con ordine su questa commessa, fattura senza ordine né commessa", () => {
    const { esito, controllo } = solo(pulita({ fattureFornitore: [fattura(), fattura({ id: "f2", imponibile_totale: 100 })] }), "fatture_fornitore_non_collegate");
    expect(controllo).toMatchObject({ gravita: "margine", righe: 2, importo: 653, ids: ["f1", "f2"], tipoRighe: "fattura_ricevuta" });
    expect(esito.inDubbio).toBe(653);
  });

  it("non sono sciolte: con ordine, con quota, con protocollo, spese generali, costo su una commessa", () => {
    const collegate = [
      fattura({ id: "a", purchase_order_id: "oda-9" }),
      fattura({ id: "b", quoteOrdini: 1 }),
      fattura({ id: "c", protocollo_commessa_id: ALTRA }),
      fattura({ id: "d", protocollo_spese_generali: true }),
      fattura({ id: "e", costo: { order_id: ALTRA, allocations: [], purchase_order_id: null } }),
      fattura({ id: "f", costo: { order_id: null, allocations: [{ order_id: ALTRA, pct: 100 }], purchase_order_id: null } }),
      fattura({ id: "g", costo: { order_id: null, allocations: [], purchase_order_id: "oda-9" } }),
    ];
    expect(affidabilitaConto(pulita({ fattureFornitore: collegate })).controlli).toEqual([]);
  });

  it("un costo senza commessa non basta a collegarla; note di credito, annullate e altri fornitori fuori", () => {
    const { controllo } = solo(pulita({
      fattureFornitore: [
        fattura({ id: "a", costo: { order_id: null, allocations: [], purchase_order_id: null } }),
        fattura({ id: "b", tipo_documento: "TD04" }),
        fattura({ id: "c", stato: "annullata" }),
        fattura({ id: "d", fornitore_id: "forn-estraneo" }),
      ],
    }), "fatture_fornitore_non_collegate");
    expect(controllo.ids).toEqual(["a"]);
  });

  it("un fornitore con solo ordini in bozza non conta", () => {
    expect(affidabilitaConto(pulita({
      ordini: [{ id: "oda-1", status: "bozza", subtotal: 100, supplier_id: "forn-1", fatturato: false }],
      fattureFornitore: [fattura()],
    })).controlli).toEqual([]);
  });
});

describe("ore senza costo", () => {
  it("stima l'importo con la tariffa media delle ore valorizzate, e lo dichiara", () => {
    const { esito, controllo } = solo(pulita({
      ore: [
        { id: "p1", origine: "assegnazione", ore: 8, costo: 240 },
        { id: "p2", origine: "assegnazione", ore: 8, costo: 208 },
        { id: "r1", origine: "rapportino", ore: 7, costo: 0 },
        { id: "p3", origine: "assegnazione", ore: 0, costo: 0 },
      ],
    }), "ore_senza_costo");
    expect(controllo).toMatchObject({
      gravita: "margine", righe: 1, importo: 196, importoStimato: true, ids: ["r1"], tipoRighe: "rapportino",
      parametri: { n: 7 }, idsPerTipo: { rapportino: ["r1"], assegnazione: [] },
    });
    expect(esito.inDubbio).toBe(196);
    expect(esito.inDubbioPerDifetto).toBe(false);
  });

  it("senza nessuna ora valorizzata l'importo non si inventa: resta vuoto e il dubbio è per difetto", () => {
    const { esito, controllo } = solo(pulita({ ore: [{ id: "p1", origine: "assegnazione", ore: 1, costo: null }] }), "ore_senza_costo");
    expect(controllo).toMatchObject({ importo: null, importoStimato: false, tipoRighe: "assegnazione" });
    expect(controllo.frase).toBe("{n} ora lavorata senza costo");
    expect(esito.inDubbio).toBe(0);
    expect(esito.inDubbioPerDifetto).toBe(true);
  });

  it("le ore del rapportino: le presenze se ci sono, altrimenti la testata", () => {
    expect(oreRapportino({ ore_lavorate: 7, ore_straordinario: null, presenze: null })).toBe(7);
    expect(oreRapportino({ ore_lavorate: 8, ore_straordinario: 2, presenze: [] })).toBe(10);
    expect(oreRapportino({ ore_lavorate: 8, ore_straordinario: 0, presenze: [{ ore: 8 }, { ore: "6.5" }, {}] })).toBe(14.5);
  });
});

describe("subappalto a contratto senza maturato", () => {
  it("contratto firmato, nessun SAL: l'intero contratto è in dubbio", () => {
    const { controllo } = solo(pulita({
      subappalti: [
        { origine_tipo: "subappalto", origine_id: "contr-1", contratto: 28000, maturato_lordo: 0 },
        { origine_tipo: "subappalto", origine_id: "contr-2", contratto: 9000, maturato_lordo: 1000 },
        { origine_tipo: "subappalto", origine_id: "ditta-senza-contratto", contratto: null, maturato_lordo: null },
        { origine_tipo: "costo", origine_id: "c1", contratto: null, maturato_lordo: null },
      ],
    }), "subappalto_senza_maturato");
    expect(controllo).toMatchObject({ gravita: "margine", righe: 1, importo: 28000, ids: ["contr-1"], tipoRighe: "contratto_subappalto" });
  });
});

describe("lavorazioni senza costo previsto", () => {
  it("senza previsto o col previsto incompleto; l'importo è il venduto che resta senza confronto", () => {
    const { controllo } = solo(pulita({
      lavorazioni: [
        { id: "fase-1", costoPrevisto: 0, costoIncompleto: false, venduto: 4000 },
        { id: "fase-2", costoPrevisto: 800, costoIncompleto: true, venduto: 1500 },
        { id: "fase-3", costoPrevisto: 900, costoIncompleto: false, venduto: 2000 },
      ],
    }), "lavorazioni_senza_previsto");
    expect(controllo).toMatchObject({ gravita: "dettaglio", righe: 2, importo: 5500, ids: ["fase-1", "fase-2"], tipoRighe: "fase" });
  });

  it("senza venduto sulle fasi l'importo resta vuoto", () => {
    expect(solo(pulita({ lavorazioni: [{ id: "fase-1", costoPrevisto: 0, costoIncompleto: false, venduto: null }] }), "lavorazioni_senza_previsto").controllo.importo).toBeNull();
  });
});

describe("l'elenco", () => {
  it("prima quello che cambia il margine, poi per importo; in dubbio solo il margine", () => {
    const esito = affidabilitaConto(pulita({
      costi: [costo({ conto_generale_id: null, amount: 90000 })],
      fattureFornitore: [fattura()],
      subappalti: [{ origine_tipo: "subappalto", origine_id: "contr-1", contratto: 28000, maturato_lordo: 0 }],
    }));
    expect(esito.controlli.map((k) => k.codice)).toEqual(["subappalto_senza_maturato", "fatture_fornitore_non_collegate", "costi_senza_conto"]);
    expect(esito).toMatchObject({ daSistemare: 3, inDubbio: 28553, completo: false });
  });

  it("ogni controllo porta una frase, una spiegazione e un posto dove andare", () => {
    const esito = affidabilitaConto(pulita({
      costi: [costo({ conto_generale_id: null, order_work_phase_id: null, allocations: [{ order_id: COMMESSA, pct: 50 }] })],
      ordini: [{ id: "oda-1", status: "ricevuto", subtotal: 2000, supplier_id: "forn-1", fatturato: false }],
      fattureFornitore: [fattura()],
      ore: [{ id: "p1", origine: "assegnazione", ore: 2, costo: 0 }],
      subappalti: [{ origine_tipo: "subappalto", origine_id: "contr-1", contratto: 100, maturato_lordo: null }],
      lavorazioni: [{ id: "fase-1", costoPrevisto: 0, costoIncompleto: false, venduto: 10 }],
    }));
    expect(esito.controlli).toHaveLength(8);
    for (const k of esito.controlli) {
      expect(k.frase).toContain("{n}");
      expect(k.spiegazione.length).toBeGreaterThan(10);
      expect(k.azione.length).toBeGreaterThan(3);
      expect(k.percorso.startsWith("/azienda/")).toBe(true);
      expect(k.ids).toHaveLength(k.righe);
    }
  });
});

it("un costo sul suo ordine non è «senza fase» se gli articoli dell'ordine hanno la fase", () => {
  const costi = [costo({ order_work_phase_id: null, fase_da_articoli: true }), costo({ id: "c2", amount: 500, order_work_phase_id: null })];
  const { controllo } = solo(pulita({ costi }), "costi_senza_fase");
  expect(controllo).toMatchObject({ righe: 1, importo: 500, ids: ["c2"] });
});
