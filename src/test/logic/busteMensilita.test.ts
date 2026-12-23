import { describe, expect, it } from "vitest";
import { leggiPagina, mensilitaBusta, raggruppaPagine } from "@/lib/paghe/lettoreBustePaga";
import { chiaveBusta, esitoBusta, mensilitaDelMese, nettoDiverso, type CedolinoPresente } from "@/lib/paghe/esitoBusta";
import { controlloBozze } from "@/lib/finance/controlloAnno";
import { mesiPaga } from "@/lib/orders/operaiConto";

const CF_A = "RSSMRA80A01F205X", CF_B = "BNCLRA85M41L219K";
const busta = (cf: string | null, periodo: string, netto: string | null, extra: string[] = []) => [
  "PERIODO DI RETRIBUZIONE", periodo, "COGNOME E NOME | CODICE FISCALE", cf ? `0000001 | ROSSI MARIO | ${cf}` : "0000001 | ROSSI MARIO",
  "Retribuzione | 11,83185 | 164,00000 ORE | 1.940,42", ...extra, "NETTO DEL MESE", ...(netto ? [`${netto} €`] : []),
];
const leggi = (righe: string[][]) => raggruppaPagine(righe.map((r, i) => ({ ...leggiPagina(r, i), tipo: "cedolino" as const })));

describe("mensilità della busta", () => {
  it("si legge nell'intestazione del periodo", () => {
    expect(mensilitaBusta(busta(CF_A, "Dicembre 2026 Tredicesima", "900,00"))).toBe("tredicesima");
    expect(mensilitaBusta(busta(CF_A, "14ma mensilità | Giugno 2026", "900,00"))).toBe("quattordicesima");
    expect(mensilitaBusta(busta(CF_A, "Dicembre 2026 Mens. agg.", "900,00"))).toBe("aggiuntiva");
  });
  it("ratei e voci di una busta ordinaria non la cambiano", () => {
    expect(mensilitaBusta(busta(CF_A, "Dicembre 2026", "1.500,00", ["Rateo tredicesima | 120,00", "Tredicesima mensilità | 1.200,00"]))).toBeNull();
    expect(mensilitaBusta(["PERIODO DI RETRIBUZIONE", "Settembre 2026", "RATEI TREDICESIMA MATURATI"])).toBeNull();
  });
  it.each([
    "Dicembre 2026 | 13.ma mensilità", "13^ MENS. | Dicembre 2026", "Dicembre 2026 - XIII mensilità", "Dicembre 2026 | Gratifica natalizia",
    "Dicembre 2026 | 13a mensilita'", "Dicembre 2026 13ma",
  ])("riconosce «%s»", (periodo) => {
    expect(leggiPagina(["Cedolino paga", ...busta(CF_A, periodo, "900,00")], 0)).toMatchObject({ mensilita: "tredicesima", mese: 12, anno: 2026 });
  });
  it.each(["CEDOLINO GRATIFICA NATALIZIA 2026", "LIBRO UNICO DEL LAVORO - TREDICESIMA MENSILITA' 2026", "Gratifica natalizia dicembre 2026", "Tredicesima mensilità"])(
    "la riconosce anche nel titolo del foglio: «%s»", (titolo) => {
      expect(mensilitaBusta([titolo, ...busta(CF_A, "Dicembre 2026", "900,00")], 12)).toBe("tredicesima");
    });
  it("la quattordicesima si scrive in tanti modi", () => {
    for (const p of ["Giugno 2026 | 14.ma mensilità", "XIV mensilità | Luglio 2026"]) expect(mensilitaBusta(busta(CF_A, p, "900,00"))).toBe("quattordicesima");
  });
  it("le etichette di ratei e accantonamenti non sono la mensilità", () => {
    const corpo = ["Ferie | Permessi | Tredicesima", "Accantonamento gratifica natalizia Cassa Edile", "GRATIFICA NATALIZIA", "TREDICESIMA", "13MA"];
    expect(mensilitaBusta(busta(CF_A, "Dicembre 2026", "1.500,00", corpo), 12)).toBeNull();
    expect(mensilitaBusta(["PERIODO DI RETRIBUZIONE", "Settembre 2026", "Tredicesima", "13 mensilità"], 9)).toBeNull();
  });
  it("«Tredicesima 2026» senza il mese è dicembre", () => {
    const p = leggiPagina(["Cedolino paga", ...busta(CF_A, "Tredicesima 2026", "900,00"), "Data assunzione | marzo 2019"], 0);
    expect(p).toMatchObject({ mensilita: "tredicesima", mese: 12, anno: 2026 });
  });
  it("tredicesima e dicembre della stessa persona restano due buste", () => {
    const docs = leggi([busta(CF_A, "Dicembre 2026", "1.500,00"), busta(CF_A, "Dicembre 2026 Tredicesima", "900,00")]);
    expect(docs.map((d) => [d.mensilita ?? "ordinaria", d.netto])).toEqual([["ordinaria", 1500], ["tredicesima", 900]]);
  });
});

describe("pagine senza codice fiscale", () => {
  it("dopo una busta chiusa non si attaccano alla persona di prima", () => {
    const docs = leggi([busta(CF_A, "Settembre 2026", "1.500,00"), busta(null, "Settembre 2026", "1.700,00"), busta(CF_B, "Settembre 2026", "1.600,00")]);
    expect(docs.map((d) => [d.codiceFiscale, d.pagine])).toEqual([[CF_A, [0]], [null, [1]], [CF_B, [2]]]);
  });
  it("la seconda facciata di una busta ancora senza netto resta con la prima", () => {
    const docs = leggi([busta(CF_A, "Settembre 2026", null), busta(null, "Settembre 2026", "1.500,00")]);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ codiceFiscale: CF_A, netto: 1500, pagine: [0, 1] });
  });
});

describe("cosa succede a una busta ricaricata", () => {
  const presente = (p: Partial<CedolinoPresente>): CedolinoPresente => ({ employee_id: "e", anno: 2026, mese: 9, mensilita: "ordinaria", netto: 1500, stato: "emesso", scadenza: null, documento: null, ...p });
  it("il netto già pagato, anche in acconto, non cambia", () => {
    expect(esitoBusta(presente({ stato: "pagato" }), 1600)).toBe("pagata");
    expect(esitoBusta(presente({ scadenza: { status: "parziale", paid_amount: 500 } }), 1600)).toBe("pagata");
    expect(esitoBusta(presente({ stato: "pagato" }), 1500)).toBeNull();
  });
  it("la busta consegnata resta finché la nuova non si pubblica", () => {
    expect(esitoBusta(presente({ documento: { pubblicato_at: "2026-10-01" } }), 1600)).toBe("consegnata");
    expect(esitoBusta(presente({}), 1600)).toBeNull();
  });
  it("un netto diverso va spiegato, uno uguale no", () => {
    expect(nettoDiverso(presente({}), 1200)).toBe(true);
    expect(nettoDiverso(presente({}), 1500)).toBe(false);
    expect(nettoDiverso(presente({ netto: null }), null)).toBe(false);
    expect([12, 6, 7, 3].map(mensilitaDelMese)).toEqual(["tredicesima", "quattordicesima", "quattordicesima", "aggiuntiva"]);
  });
  it("tredicesima e stipendio hanno chiavi diverse", () => {
    expect(chiaveBusta("e", 2026, 12, "tredicesima")).not.toBe(chiaveBusta("e", 2026, 12));
    expect(chiaveBusta("e", 2026, 12, null)).toBe(chiaveBusta("e", 2026, 12, "ordinaria"));
  });
});

describe("due buste nello stesso mese", () => {
  const c = { anno: 2026, mese: 12, data_pagamento: null as string | null };
  it("nella commessa si sommano, e il mese è pagato solo se lo sono tutte", () => {
    const [m] = mesiPaga("2026-12-01", "2026-12-31", [{ ...c, stato: "pagato", netto: 900, data_pagamento: "2026-12-20" }, { ...c, stato: "emesso", netto: 1500 }]);
    expect(m).toMatchObject({ stato: "Emesso", netto: 2400 });
    expect(mesiPaga("2026-12-01", "2026-12-31", [{ ...c, stato: "emesso", netto: 1500 }, { ...c, stato: "bozza", netto: 900 }])[0]).toMatchObject({ stato: "Emesso", netto: 1500 });
  });
  it("la bozza della tredicesima non è un doppione dello stipendio", () => {
    const r = { employee_id: "e", mese: 12, lordo: 1000, contributi_datore: 300 };
    expect(controlloBozze([{ ...r, stato: "emesso" }, { ...r, stato: "bozza", mensilita: "tredicesima" }], 12).stima).not.toBeNull();
    expect(controlloBozze([{ ...r, stato: "emesso" }, { ...r, stato: "bozza" }], 12).stima).toBeNull();
  });
});
