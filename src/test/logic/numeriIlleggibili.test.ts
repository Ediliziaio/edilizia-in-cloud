/**
 * I numeri dell'editor che non si leggono («12o»): nello stato valgono NaN, e finché ce n'è uno non si salva (23/12/2026).
 *
 * I totali si contano senza quel numero e gli altri campi restano come sono: né un «NaN €» nel riepilogo, né rate
 * rifatte in parti uguali perché per un attimo il totale è passato da zero.
 */
import { describe, expect, it } from "vitest";
import { controllaDocumento, numeriIlleggibili, senzaIlleggibili } from "@/lib/fatturazione/numeriIlleggibili";
import { editorReducer, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import type { DocumentoFiscale, RigaDocumento } from "@/types/fatturazione";

const riga = (id: string, cambi: Partial<RigaDocumento> = {}) => ({
  id, numero_linea: 1, descrizione: "Posa", quantita: 1, unita_misura: "pz", prezzo_unitario: 100,
  aliquota_iva: "22", imponibile: 100, imposta: 22, totale_riga: 122, ...cambi,
}) as RigaDocumento;
const rata = (numero: number, importo: number) => ({
  numero_rata: numero, data_scadenza: `2027-0${numero}-22`, importo, metodo_pagamento: "MP05", pagato: false,
}) as DocumentoFiscale["scadenze_pagamento"][number];
const doc = (cambi: Partial<EditorState> = {}) => ({
  id: "d1", tipo: "fattura", stato: "bozza", data_emissione: "2026-12-23",
  cliente_snapshot: { ragione_sociale: "Cliente di prova S.r.l.", partita_iva: "01234567897", indirizzo_via: "Via Roma 1", indirizzo_cap: "00100", indirizzo_comune: "Roma", indirizzo_provincia: "RM", indirizzo_nazione: "IT" },
  metodo_pagamento_codice: "MP05", righe: [riga("a")], scadenze_pagamento: [], ...cambi,
}) as EditorState;
const aperto = (cambi: Partial<EditorState> = {}) => editorReducer({}, { type: "INIT", payload: doc(cambi) as DocumentoFiscale });

describe("numeriIlleggibili", () => {
  it("dice dove: la riga, la rata, l'opzione", () => {
    const trovati = numeriIlleggibili(doc({
      righe: [riga("a"), riga("b", { quantita: NaN, prezzo_unitario: NaN, sconto_percentuale: NaN })],
      scadenze_pagamento: [rata(1, 50), rata(2, NaN)], arrotondamento: NaN, sconto_globale_percentuale: NaN,
      bollo_virtuale: true, bollo_importo: NaN, ritenuta_acconto: true, ritenuta_aliquota: NaN,
    }));
    expect(trovati.map((x) => x.field)).toEqual([
      "righe[1].quantita", "righe[1].prezzo_unitario", "righe[1].sconto_percentuale", "scadenze_pagamento",
      "sconto_globale_percentuale", "arrotondamento", "bollo_importo", "ritenuta_aliquota",
    ]);
    expect(trovati.every((x) => x.severity === "error")).toBe(true);
    expect(trovati[0].message).toMatch(/^Riga 2.*quantità/);
    expect(trovati[3].message).toMatch(/^Rata 2/);
  });

  it("un documento a posto non ha niente da dire, nemmeno coi campi vuoti", () => {
    expect(numeriIlleggibili(doc({ arrotondamento: undefined, sconto_globale_percentuale: undefined }))).toEqual([]);
    expect(numeriIlleggibili({})).toEqual([]);
  });

  it("quello di un'opzione spenta non conta: non si salva e non si calcola", () => {
    expect(numeriIlleggibili(doc({
      cassa_previdenziale: false, cassa_aliquota: NaN, rivalsa_aliquota: NaN, ritenuta_aliquota: NaN,
      altra_ritenuta_aliquota: NaN, bollo_virtuale: false, bollo_importo: NaN,
    }))).toEqual([]);
  });
});

describe("senzaIlleggibili", () => {
  it("se non c'è niente da togliere è lo stesso oggetto", () => {
    const d = doc();
    expect(senzaIlleggibili(d)).toBe(d);
  });

  it("toglie solo quelli, senza toccare l'originale", () => {
    const d = doc({ righe: [riga("a", { quantita: NaN }), riga("b")], scadenze_pagamento: [rata(1, NaN)], bollo_importo: NaN });
    const pulito = senzaIlleggibili(d);
    expect(pulito.righe?.map((r) => r.quantita)).toEqual([0, 1]);
    expect(pulito.righe?.[1]).toBe(d.righe?.[1]);
    expect(pulito.scadenze_pagamento?.[0].importo).toBe(0);
    expect(pulito.bollo_importo).toBeUndefined();
    expect(d.righe?.[0].quantita).toBeNaN();
  });
});

describe("i totali con un numero che non si legge", () => {
  it("contano le altre righe, e il campo resta da correggere", () => {
    const prima = aperto({ righe: [riga("a"), riga("b", { prezzo_unitario: 50 })] });
    const dopo = editorReducer(prima, { type: "UPDATE_RIGA", index: 0, riga: { quantita: NaN } });
    expect(dopo.righe?.[0]).toMatchObject({ quantita: NaN, imponibile: 0, totale_riga: 0 });
    expect(dopo).toMatchObject({ subtotale: 50, imponibile_totale: 50, iva_totale: 11, totale_documento: 61, totale_da_pagare: 61 });
    expect(editorReducer(dopo, { type: "UPDATE_RIGA", index: 0, riga: { quantita: 3 } })).toMatchObject({ subtotale: 350 });
  });

  it.each([
    ["l'arrotondamento", { arrotondamento: NaN }, 122],
    ["lo sconto sul totale", { sconto_globale_percentuale: NaN }, 122],
    ["il bollo", { bollo_virtuale: true, bollo_importo: NaN }, 124],
    ["l'aliquota della ritenuta", { ritenuta_acconto: true, ritenuta_aliquota: NaN }, 122],
  ] as const)("%s", (_nome, campi, totale) => {
    const dopo = editorReducer(aperto(), { type: "SET_PAGAMENTO", fields: campi });
    expect(dopo.totale_da_pagare).toBe(totale);
    expect(dopo).toMatchObject(campi);
  });

  it("il piano 30/70 resta 30/70 dopo la correzione, e segue il totale nuovo", () => {
    const prima = aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] });
    const rotto = editorReducer(prima, { type: "UPDATE_RIGA", index: 0, riga: { quantita: NaN } });
    expect(rotto.scadenze_pagamento?.map((r) => r.importo)).toEqual([36.6, 85.4]);
    // Un'altra modifica nel frattempo non fa perdere il conto.
    const ancora = editorReducer(rotto, { type: "SET_FIELD", field: "note_interne", value: "x" });
    const corretto = editorReducer(ancora, { type: "UPDATE_RIGA", index: 0, riga: { quantita: 2 } });
    expect(corretto.totale_da_pagare).toBe(244);
    expect(corretto.scadenze_pagamento?.map((r) => r.importo)).toEqual([73.2, 170.8]);
  });

  describe("riscrivendo un numero un tasto alla volta", () => {
    const scrivi = (stato: EditorState, campo: "quantita" | "prezzo_unitario", numeri: number[]) =>
      numeri.reduce((s, n) => editorReducer(s, { type: "UPDATE_RIGA", index: 0, riga: { [campo]: n } }), stato);
    const importi = (stato: EditorState) => stato.scadenze_pagamento?.map((r) => r.importo);

    it("il campo svuotato azzera le rate, ma il 30/70 torna: non due parti uguali", () => {
      const vuoto = scrivi(aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] }), "quantita", [0]);
      expect(importi(vuoto)).toEqual([0, 0]);
      expect(importi(scrivi(vuoto, "quantita", [2]))).toEqual([73.2, 170.8]);
    });

    it("gli importi piccoli di passaggio non spostano le proporzioni", () => {
      // 1 € fa rate da 0,37 e 0,85: ripartendo da lì, a 1.250 € la prima era 462,50 invece di 457,50.
      const stato = scrivi(aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] }), "prezzo_unitario", [0, 1, 12, 125, 1250]);
      expect(importi(stato)).toEqual([457.5, 1067.5]);
    });

    it("un piano scelto a totale zero riparte in parti uguali, anche dopo un altro piano", () => {
      const vuoto = scrivi(aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] }), "quantita", [0]);
      const scelto = editorReducer(vuoto, { type: "SET_SCADENZE", scadenze: [rata(1, 0), rata(2, 0)] });
      expect(importi(scrivi(scelto, "quantita", [1]))).toEqual([61, 61]);
    });

    it("rate scritte a mano prima del totale: quando tornano, seguono il totale da lì", () => {
      const aMano = editorReducer(aperto(), { type: "SET_SCADENZE", scadenze: [rata(1, 61), rata(2, 183)] });
      const pari = scrivi(aMano, "quantita", [2]);
      expect(importi(pari)).toEqual([61, 183]);
      expect(importi(scrivi(pari, "quantita", [4]))).toEqual([122, 366]);
    });

    it("cambiare la data di una rata non fa perdere il piano", () => {
      const vuoto = scrivi(aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] }), "quantita", [0]);
      const spostata = editorReducer(vuoto, { type: "UPDATE_SCADENZA", index: 0, scadenza: { data_scadenza: "2027-03-01" } });
      const dopo = scrivi(spostata, "quantita", [1]);
      expect(importi(dopo)).toEqual([36.6, 85.4]);
      expect(dopo.scadenze_pagamento?.[0].data_scadenza).toBe("2027-03-01");
    });
  });

  it("una rata che non si legge resta com'è: le altre non si rifanno su di lei", () => {
    const prima = aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] });
    const rotto = editorReducer(prima, { type: "UPDATE_SCADENZA", index: 0, scadenza: { importo: NaN } });
    const dopo = editorReducer(rotto, { type: "UPDATE_RIGA", index: 0, riga: { quantita: 2 } });
    expect(dopo.scadenze_pagamento?.map((r) => r.importo)).toEqual([NaN, 85.4]);
  });

  it("le rate riscritte a mano dopo un numero sbagliato restano quelle scritte", () => {
    const prima = aperto({ scadenze_pagamento: [rata(1, 36.6), rata(2, 85.4)] });
    const rotto = editorReducer(prima, { type: "UPDATE_RIGA", index: 0, riga: { quantita: NaN } });
    const aMano = editorReducer(rotto, { type: "SET_SCADENZE", scadenze: [rata(1, 100), rata(2, 22)] });
    const corretto = editorReducer(aMano, { type: "UPDATE_RIGA", index: 0, riga: { quantita: 2 } });
    expect(corretto.scadenze_pagamento?.map((r) => r.importo)).toEqual([100, 22]);
  });
});

describe("controllaDocumento", () => {
  it("un numero che non si legge dà un messaggio solo, non anche i controlli che ne seguono", () => {
    const stato = editorReducer(aperto({ scadenze_pagamento: [rata(1, 122)] }), { type: "UPDATE_RIGA", index: 0, riga: { quantita: NaN } });
    const errori = controllaDocumento(stato).filter((e) => e.severity === "error");
    expect(errori).toHaveLength(1);
    expect(errori[0]).toMatchObject({ field: "righe[0].quantita" });
  });

  it("gli altri controlli restano: le due cose si vedono insieme", () => {
    const stato = editorReducer(aperto({ cliente_snapshot: undefined }), { type: "UPDATE_RIGA", index: 0, riga: { prezzo_unitario: NaN } });
    expect(controllaDocumento(stato).map((e) => e.field)).toEqual(expect.arrayContaining(["righe[0].prezzo_unitario", "cliente"]));
  });

  it("senza numeri da correggere sono i controlli di sempre", () => {
    const stato = aperto({ scadenze_pagamento: [rata(1, 100)] });
    expect(controllaDocumento(stato).some((e) => e.field === "scadenze_pagamento")).toBe(true);
  });
});
