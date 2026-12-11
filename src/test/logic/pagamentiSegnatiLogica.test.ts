import { describe, expect, it } from "vitest";
import {
  FILTRI_VUOTI, argomentiRiapri, arricchisci, contaPerBanca, filtra, fatturePerRegistrazione,
  contaPerMetodo, filtriAttivi, giornoDelPagamento, intervalloChiavi, leggiVista, suggerisci, metodoComune, ordinaMovimenti, ordinaRighe, raggruppaPerFornitore, righeAbbinabili, type MovimentoCandidato, type RigaDaSistemare,
} from "@/lib/fatturazione/pagamentiSegnatiLogica";

const riga = (id: string, fornitore: string, residuo: number, extra: Partial<RigaDaSistemare> = {}): RigaDaSistemare => ({
  costo_id: `c-${id}`, fattura_id: `f-${id}`, numero_fattura: `N-${id}`, fornitore, scadenza: "2026-03-10",
  residuo, rata_id: `r-${id}`, rata_numero: 1, da_persona: true, ...extra,
});
const mov = (fattura: string, n_movimenti = 1, n_fatture = 1): MovimentoCandidato => ({
  fattura_id: fattura, movimento_id: `m-${fattura}`, data: "2026-03-12", importo: 100, controparte: null,
  descrizione: null, conto_id: "conto", n_movimenti, n_fatture,
});

describe("pagamenti segnati: logica del popup", () => {
  const righe = [
    riga("1", "Alfa Srl", 100), riga("2", "alfa srl ", 250, { scadenza: "2025-12-01", da_persona: false }),
    riga("3", "Beta", 40), riga("4", "Gamma", 900, { rata_id: null, rata_numero: null }),
  ];

  it("il movimento è unico solo se la fattura ne ha uno e non serve a un'altra", () => {
    const a = arricchisci(righe, [mov("f-1"), mov("f-2", 2), { ...mov("f-2", 2), movimento_id: "m-2b" }, mov("f-3", 1, 2)]);
    expect(a.map((r) => r.banca)).toEqual(["unico", "piu", "piu", "nessuno"]);
    expect(a[0].movimento?.movimento_id).toBe("m-f-1");
    expect(a[1].movimento).toBeNull();
    expect(contaPerBanca(a)).toEqual({ unico: 1, piu: 2, nessuno: 1 });
  });

  it("filtra per ricerca, anno, banca e origine", () => {
    const a = arricchisci(righe, [mov("f-1")]);
    expect(filtra(a, { ...FILTRI_VUOTI, cerca: "n-3" })).toHaveLength(1);
    expect(filtra(a, { ...FILTRI_VUOTI, anno: "2025" }).map((r) => r.fattura_id)).toEqual(["f-2"]);
    expect(filtra(a, { ...FILTRI_VUOTI, banca: "unico" }).map((r) => r.fattura_id)).toEqual(["f-1"]);
    expect(filtra(a, { ...FILTRI_VUOTI, origine: "import" }).map((r) => r.fattura_id)).toEqual(["f-2"]);
    expect(filtra(a, { ...FILTRI_VUOTI, origine: "persona" })).toHaveLength(3);
  });

  it("raggruppa per fornitore ignorando maiuscole e spazi, con sottototale", () => {
    const g = raggruppaPerFornitore(arricchisci(righe, [mov("f-1")]), "residuo", -1);
    expect(g.map((x) => [x.chiave, x.totale, x.righe.length])).toEqual([["gamma", 900, 1], ["alfa srl", 350, 2], ["beta", 40, 1]]);
    expect(g[1].conBanca).toBe(1);
    expect(g[1].primaScadenza).toBe("2025-12-01");
    expect(raggruppaPerFornitore(arricchisci(righe, []), "fornitore", 1).map((x) => x.chiave)).toEqual(["alfa srl", "beta", "gamma"]);
  });

  it("ordina l'elenco per importo e per numero (anche numerico)", () => {
    expect(ordinaRighe(righe, "residuo", -1).map((r) => r.residuo)).toEqual([900, 250, 100, 40]);
    const n = [riga("10", "A", 1), riga("9", "A", 1)];
    expect(ordinaRighe(n, "fattura", 1).map((r) => r.numero_fattura)).toEqual(["N-9", "N-10"]);
  });

  it("riapri: rate per id, fatture senza rata per costo", () => {
    expect(argomentiRiapri(righe)).toEqual({ costi: ["c-4"], rate: ["r-1", "r-2", "r-3"] });
    expect(argomentiRiapri([righe[0]])).toEqual({ costi: null, rate: ["r-1"] });
  });

  it("segna pagate: una voce per fattura, le righe senza fattura restano fuori", () => {
    const due = [riga("1", "A", 10), riga("1", "A", 20, { rata_id: "r-1b", scadenza: "2026-04-10" }), riga("9", "B", 5, { fattura_id: null })];
    const { fatture, senzaFattura } = fatturePerRegistrazione(due);
    expect(fatture).toEqual([{ fattura_id: "f-1", numero: "N-1", scadenze: ["2026-03-10", "2026-04-10"], dichiarata: null, metodo: null }]);
    expect(senzaFattura).toBe(1);
  });

  it("abbina: una sola riga per fattura, solo con movimento unico", () => {
    const due = arricchisci([riga("1", "A", 10), riga("1", "A", 20, { rata_id: "r-1b" }), riga("2", "B", 5)], [mov("f-1")]);
    expect(righeAbbinabili(due).map((r) => r.fattura_id)).toEqual(["f-1"]);
  });

  it("fra più movimenti vale quello che nomina il fornitore, se è uno solo", () => {
    const a = arricchisci([riga("1", "A", 10)], [{ ...mov("f-1", 2), nome_combacia: true }, { ...mov("f-1", 2), movimento_id: "m-altro" }]);
    expect(a[0].banca).toBe("unico");
    expect(a[0].movimento?.nome_combacia).toBe(true);
    expect(a[0].movimenti).toHaveLength(2);
    const due = arricchisci([riga("1", "A", 10)], [
      { ...mov("f-1", 2), nome_combacia: true }, { ...mov("f-1", 2), movimento_id: "m-2", nome_combacia: true }]);
    expect(due[0].banca).toBe("piu");
  });

  it("data e metodo dichiarati arrivano dai dettagli e il metodo si filtra", () => {
    const a = arricchisci([riga("1", "A", 10), riga("2", "B", 20)], [], [
      { fattura_id: "f-1", pagata_il: "2026-02-01", metodo: "riba" }, { fattura_id: "f-2", pagata_il: null, metodo: null }]);
    expect(a[0]).toMatchObject({ pagata_il: "2026-02-01", metodo: "riba" });
    expect(filtra(a, { ...FILTRI_VUOTI, metodo: "riba" }).map((r) => r.fattura_id)).toEqual(["f-1"]);
    expect(contaPerMetodo(a)).toEqual([["riba", 1]]);
  });

  it("giorno del pagamento: dichiarato se non è nel futuro, altrimenti scadenza", () => {
    const f = { fattura_id: "f", numero: "1", scadenze: ["2026-03-10"], dichiarata: "2026-02-20", metodo: "riba" };
    const sc = (s: readonly (string | null)[], oggi: string) => s[0] ?? oggi;
    expect(giornoDelPagamento(f, "dichiarata", "", "2026-12-11", sc)).toBe("2026-02-20");
    expect(giornoDelPagamento({ ...f, dichiarata: "2027-01-01" }, "dichiarata", "", "2026-12-11", sc)).toBe("2026-03-10");
    expect(giornoDelPagamento({ ...f, dichiarata: null }, "dichiarata", "", "2026-12-11", sc)).toBe("2026-03-10");
    expect(giornoDelPagamento(f, "data", "2026-05-05", "2026-12-11", sc)).toBe("2026-05-05");
    expect(metodoComune([f, { ...f, fattura_id: "g" }])).toBe("riba");
    expect(metodoComune([f, { ...f, metodo: "rid" }])).toBeNull();
  });

  it("movimenti ordinati: prima chi nomina il fornitore", () => {
    const m = [{ ...mov("f-1", 2), data: "2026-01-01" }, { ...mov("f-1", 2), movimento_id: "x", data: "2026-02-01", nome_combacia: true }];
    expect(ordinaMovimenti(m)[0].movimento_id).toBe("x");
  });

  it("suggerimenti: abbina il sicuro, riapre solo RiBa/RID senza movimento, il resto non si tocca", () => {
    const a = arricchisci([riga("1", "A", 10), riga("2", "B", 20), riga("3", "C", 30), riga("4", "D", 40)],
      [mov("f-1")],
      [{ fattura_id: "f-2", pagata_il: null, metodo: "riba" }, { fattura_id: "f-3", pagata_il: null, metodo: "bonifico" }]);
    const s = suggerisci(a);
    expect(s.abbina.map((r) => r.fattura_id)).toEqual(["f-1"]);
    expect(s.riapri.map((r) => r.fattura_id)).toEqual(["f-2"]);
    expect(s.lascia.map((r) => r.fattura_id).sort()).toEqual(["f-3", "f-4"]);
  });

  it("intervallo di chiavi per Maiusc+clic, in entrambi i versi", () => {
    const o = ["a", "b", "c", "d"];
    expect(intervalloChiavi(o, "b", "d")).toEqual(["b", "c", "d"]);
    expect(intervalloChiavi(o, "d", "b")).toEqual(["b", "c", "d"]);
    expect(intervalloChiavi(o, "zz", "c")).toEqual(["c"]);
  });

  it("vista salvata: legge il buono, scarta il guasto", () => {
    expect(leggiVista(null)).toBeNull();
    expect(leggiVista("{rotto")).toBeNull();
    expect(leggiVista(JSON.stringify({ raggruppa: "si" }))).toBeNull();
    const v = leggiVista(JSON.stringify({ raggruppa: false, ordine: { chiave: "scadenza", verso: 1 }, filtri: { anno: "2026", metodo: "", banca: "strano", origine: "import" } }));
    expect(v).toEqual({ raggruppa: false, ordine: { chiave: "scadenza", verso: 1 }, filtri: { anno: "2026", metodo: "", banca: "tutte", origine: "import" } });
    expect(filtriAttivi(FILTRI_VUOTI)).toBe(false);
    expect(filtriAttivi({ ...FILTRI_VUOTI, metodo: "riba" })).toBe(true);
  });
});
