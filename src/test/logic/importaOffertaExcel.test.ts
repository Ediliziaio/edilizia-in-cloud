/**
 * L'offerta della ditta da un file (29/11/2026): il foglio che mandiamo, compilato o maltrattato.
 * Intestazione sotto la testata, Rif. cancellata, colonna Importo mai presa per il prezzo, numeri
 * all'italiana, due righe sulla stessa voce, righe aggiunte, quantità cambiate, prezzi 0 e negativi.
 */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { leggiOffertaDaFile, prezziDaRighe, righeOffertaDaTabella } from "@/lib/subappaltatori/importaOffertaExcel";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

const INTESTAZIONE = ["Rif.", "Fase", "Lavorazione", "Comprende", "Quantità", "U.M.", "Prezzo unitario €", "Importo €", "Note della ditta"];

const richiesta: RichiestaDaLavorazioni = {
  id: "rich1", dittaId: "d1", ditta: "Rossi Srl", periodo: { dal: null, al: null }, creataIl: "2026-11-29",
  righe: [
    { id: "r1", ambito: "a", fase: "Scavi", descrizione: "Scavo di sbancamento", quantita: 10, unita: "m³", comprende: "posa" },
    { id: "r2", ambito: "a", fase: "Murature", descrizione: "Muratura in blocchi", quantita: 50, unita: "m²", comprende: "fornitura_e_posa" },
    { id: "r3", ambito: "a", fase: "Intonaci", descrizione: "Intonaco civile", quantita: 120, unita: "m²", comprende: "posa" },
  ],
} as RichiestaDaLavorazioni;

const testata = [["Edilizia Test Srl"], ["Richiesta di offerta n. 7"], ["Commessa: Villa Bianchi"], []];

const nostro = (prezzi: Array<unknown>, extra: unknown[][] = []) => [
  ...testata,
  INTESTAZIONE,
  ["r1", "Scavi", "Scavo di sbancamento", "solo posa", 10, "m³", prezzi[0], null, null],
  ["r2", "Murature", "Muratura in blocchi", "fornitura e posa", 50, "m²", prezzi[1], null, "Compresa malta"],
  ["r3", "Intonaci", "Intonaco civile", "solo posa", 120, "m²", prezzi[2], null, null],
  ...extra,
  ["", "", "Totale", "", "", "", "", 9999, ""],
];

async function comeFile(righe: unknown[][], nome = "offerta.xlsx", fogli?: Array<[string, unknown[][]]>): Promise<File> {
  const libro = new ExcelJS.Workbook();
  for (const [n, rr] of fogli ?? [["Offerta", righe]]) {
    const f = libro.addWorksheet(n);
    for (const r of rr) f.addRow(r as ExcelJS.CellValue[]);
  }
  const b = (await libro.xlsx.writeBuffer()) as unknown as Uint8Array;
  return new File([b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer], nome);
}

const esito = (tabella: unknown[][]) => {
  const { righe, errore } = righeOffertaDaTabella(tabella);
  expect(errore).toBeNull();
  return prezziDaRighe(righe, richiesta);
};

describe("offerta della ditta da un file", () => {
  it("il nostro foglio compilato: prezzi, note, niente avvisi; la riga Totale non è una voce", () => {
    const e = esito(nostro([12.5, 80, 18]));
    expect(e.prezzi).toEqual({ r1: 12.5, r2: 80, r3: 18 });
    expect(e.note).toEqual({ r2: "Compresa malta" });
    expect([e.abbinate, e.scoperte, e.errore, e.avvisi]).toEqual([3, 0, null, []]);
  });

  it("trova l'intestazione sotto la testata e dà il numero di riga del file", () => {
    const { righe } = righeOffertaDaTabella(nostro([1, 2, 3]));
    expect(righe.map((r) => [r.riga, r.rif, r.prezzo])).toEqual([[6, "r1", 1], [7, "r2", 2], [8, "r3", 3]]);
  });

  it("con la colonna Rif. cancellata abbina per descrizione, anche con colonne spostate e titoli riscritti", () => {
    const e = esito([
      ["Lavori offerti da Rossi"],
      ["Descrizione", "P.U.", "Q.tà", "UM"],
      ["SCAVO DI SBANCAMENTO", 12, 10, "mc"],
      ["Muratura in  blocchi.", 80, 50, "mq"],
    ]);
    expect(e.prezzi).toEqual({ r1: 12, r2: 80 });
    expect(e.scoperte).toBe(1);
  });

  it("senza Rif., la Lavorazione «sottofase\\ndescrizione» si abbina con l'ultima riga (o la prima)", () => {
    const e = esito([
      INTESTAZIONE,
      ["", "Scavi", "Fondazioni\nScavo di sbancamento", "solo posa", 10, "m³", 12, 0, null],
      ["", "Murature", "Muratura in blocchi\nPiano terra", "", 50, "m²", 80, 0, null],
    ]);
    expect(e.prezzi).toEqual({ r1: 12, r2: 80 });
  });

  it("la colonna Importo non è mai presa per il prezzo", () => {
    const e = esito([
      ["Rif.", "Lavorazione", "Quantità", "Importo €", "Prezzo €/mq"],
      ["r1", "Scavo di sbancamento", 10, 125, 12.5],
      ["r2", "Muratura in blocchi", 50, 4000, ""],
    ]);
    expect(e.prezzi).toEqual({ r1: 12.5 });
    // senza colonna di prezzo c'è solo l'importo: l'intestazione non si riconosce
    expect(righeOffertaDaTabella([["Rif.", "Lavorazione", "Quantità", "Importo €"], ["r1", "Scavo", 10, 125]]).errore).toMatch(/intestazione/);
  });

  it("legge i prezzi all'italiana e con €, e li porta al centesimo dicendolo", () => {
    const e = esito(nostro(["1.250,00", "€ 8,50", "18,123456"]));
    // Al centesimo, come li registra l'offerta: senza, il campo li rifiutava in silenzio.
    expect(e.prezzi).toEqual({ r1: 1250, r2: 8.5, r3: 18.12 });
    expect(e.avvisi).toEqual([expect.stringMatching(/Intonaco civile.*prezzo 18,1235 arrotondato a 18,12.*al centesimo/)]);
  });

  it("un prezzo che viene da una formula non blocca il salvataggio: si arrotonda e lo dice", () => {
    const e = esito(nostro([1000 / 120, 8.5, 18]));
    expect(e.prezzi).toEqual({ r1: 8.33, r2: 8.5, r3: 18 });
    expect(e.avvisi).toEqual([expect.stringMatching(/Scavo di sbancamento.*arrotondato a 8,33/)]);
  });

  it("due righe sulla stessa voce: nessuna passa, e l'avviso le nomina", () => {
    const e = esito(nostro([12, 80, 18], [["r1", "", "Scavo di sbancamento", "", 10, "m³", 15, null, null]]));
    expect(e.prezzi).toEqual({ r2: 80, r3: 18 });
    expect(e.scoperte).toBe(1);
    // Un avviso solo per il gruppo: due uguali erano due <li> con la stessa chiave e la stessa frase.
    expect(e.avvisi).toHaveLength(1);
    expect(e.avvisi[0]).toMatch(/Righe 6 e 9 .*Scavo di sbancamento.*due righe sulla stessa voce/);
  });

  it("una riga aggiunta dalla ditta non si abbina e viene segnalata con numero e descrizione", () => {
    const e = esito(nostro([12, 80, 18], [["", "", "Ponteggio extra", "", 1, "cad", 500, null, null]]));
    expect(e.prezzi).toEqual({ r1: 12, r2: 80, r3: 18 });
    expect(e.avvisi).toEqual(["Riga 9 «Ponteggio extra»: non corrisponde a nessuna voce della richiesta: ignorata."]);
  });

  it("mai per posizione: stessa posizione ma nome e Rif. diversi = non abbinata", () => {
    const e = esito([["Lavorazione", "Prezzo"], ["Qualcosa di diverso", 10]]);
    expect(e.prezzi).toEqual({});
    expect(e.errore).toMatch(/nessuna delle voci della richiesta/);
  });

  it("la quantità cambiata oltre lo 0,5% passa col prezzo ma con un avviso esplicito", () => {
    const e = esito([
      INTESTAZIONE,
      ["r1", "", "Scavo di sbancamento", "", 12, "m³", 12.5, null, null],
      ["r2", "", "Muratura in blocchi", "", 50.2, "m²", 80, null, null],
    ]);
    expect(e.prezzi).toEqual({ r1: 12.5, r2: 80 });
    expect(e.avvisi).toEqual(["Riga 2 «Scavo di sbancamento»: la ditta ha scritto 12 m³ invece di 10: il prezzo è stato preso, ma l'importo non tornerà."]);
  });

  it("prezzo 0 o vuoto = nessun prezzo; negativo = nessun prezzo con avviso", () => {
    const e = esito(nostro([0, -5, ""]));
    expect(e.prezzi).toEqual({});
    expect(e.avvisi).toEqual([
      expect.stringMatching(/Riga 6 «Scavo di sbancamento»: prezzo 0, voce lasciata da quotare/),
      "Riga 7 «Muratura in blocchi»: prezzo negativo (-5), ignorato.",
    ]);
    expect(e.errore).toMatch(/nessuna ha un prezzo valido/);
    expect(e.scoperte).toBe(3);
  });

  it("«Importo unitario €» è il prezzo unitario, «Importo €» resta il totale di riga", () => {
    const e = esito([
      ["Rif.", "Lavorazione", "Quantità", "Importo unitario €", "Importo €"],
      ["r1", "Scavo di sbancamento", 10, 12, 120],
    ]);
    expect(e.prezzi).toEqual({ r1: 12 });
  });

  it("un file estraneo dà errore, un foglio senza intestazione pure", () => {
    const e = esito([["Nome", "Prezzo"], ["Mario Rossi", 10], ["Luigi", 20]]);
    expect(e.errore).toBe("Nel file non ho trovato nessuna delle voci della richiesta: controlla di aver usato il foglio che ti abbiamo mandato.");
    expect(e.prezzi).toEqual({});
    expect(righeOffertaDaTabella([["Nome", "Telefono"], ["Rossi", "333"]]).errore).toMatch(/intestazione/);
  });

  it("scarta titoli di sezione e righe Totale/IVA/Note", () => {
    const { righe } = righeOffertaDaTabella([
      ["Rif.", "Lavorazione", "Quantità", "Prezzo unitario"],
      ["", "OPERE MURARIE", "", ""],
      ["r2", "Muratura in blocchi", 50, 80],
      ["", "Subtotale", "", 4000],
      ["", "IVA 22%", "", 880],
      ["", "Note: validità 30 giorni", "", ""],
    ]);
    expect(righe.map((r) => r.descrizione)).toEqual(["Muratura in blocchi"]);
  });

  it("leggiOffertaDaFile: un vero .xlsx con righe vuote e numero di riga come in Excel", async () => {
    const f = await comeFile(nostro(["1.250,00", 80, 18], [["", "", "Extra", "", "", "", 5, null, null]]));
    const e = await leggiOffertaDaFile(f, richiesta);
    expect(e.prezzi).toEqual({ r1: 1250, r2: 80, r3: 18 });
    expect(e.avvisi).toEqual(["Riga 9 «Extra»: non corrisponde a nessuna voce della richiesta: ignorata."]);
    expect(e.errore).toBeNull();
  });

  it("leggiOffertaDaFile: sceglie il primo foglio che si legge, anche se non è il primo", async () => {
    const f = await comeFile([], "offerta.xlsx", [["Istruzioni", [["Compilare i prezzi"]]], ["Offerta", nostro([1, 2, 3])]]);
    expect((await leggiOffertaDaFile(f, richiesta)).prezzi).toEqual({ r1: 1, r2: 2, r3: 3 });
  });

  it("leggiOffertaDaFile: CSV con punto e virgola, e file che non si apre", async () => {
    const csv = "Rif.;Lavorazione;Quantità;Prezzo unitario €\nr1;Scavo di sbancamento;10;12,50\nr3;Intonaco civile;120;\"1.018,00\"\n";
    const e = await leggiOffertaDaFile(new File([csv], "offerta.csv", { type: "text/csv" }), richiesta);
    expect(e.prezzi).toEqual({ r1: 12.5, r3: 1018 });
    expect(e.scoperte).toBe(1);
    const rotto = await leggiOffertaDaFile(new File(["non sono un excel"], "offerta.xlsx"), richiesta);
    expect(rotto.errore).toMatch(/Non riesco ad aprire/);
    expect(rotto.prezzi).toEqual({});
    expect((await leggiOffertaDaFile(new File(["x"], "offerta.pdf"), richiesta)).errore).toMatch(/non si legge/);
  });
});
