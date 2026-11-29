/**
 * 29/11/2026 — Il giro completo del foglio della richiesta d'offerta al subappaltatore:
 * lo generiamo noi, la ditta ci scrive i prezzi, lo rileggiamo. Qui si verifica la promessa
 * che regge tutto il resto — «prende i prezzi esatti» — contro il file vero, non contro una
 * tabella finta: i due pezzi (generazione e lettura) sono scritti separati e devono combaciare.
 */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { INTESTAZIONI_OFFERTA, fileFoglioRichiesta } from "@/lib/subappaltatori/richiestaOffertaExcel";
import { leggiOffertaDaFile } from "@/lib/subappaltatori/importaOffertaExcel";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

const azienda = { id: "azienda", name: "Noi Srl" };
const richiesta: RichiestaDaLavorazioni = {
  id: "7f3a9c21-0000-4000-8000-000000000001",
  dittaId: "alfa", ditta: "Impresa Alfa", commessa: "C-12/26", creataIl: "2026-11-20T09:00:00Z",
  luogo: "Via Roma 1, Treviso", scadenza: "2026-12-05", periodo: { dal: null, al: null },
  righe: [
    { id: "v1", ambito: "v:scavo", fase: "Movimento terra", descrizione: "Scavo di sbancamento", quantita: 10, unita: "m³", comprende: "posa" },
    // Con la sottofase la cella diventa «sottofase\ndescrizione»: è il caso che rompe l'abbinamento per nome.
    { id: "v2", ambito: "v:massetto", fase: "Pavimenti", sottofase: "Piano primo", descrizione: "Massetto alleggerito", quantita: 120.5, unita: "mq", comprende: "fornitura_e_posa" },
    { id: "v3", ambito: "v:ponteggio", fase: "Sicurezza", descrizione: "Ponteggio di facciata", quantita: 1, unita: "a corpo", comprende: "posa" },
  ],
};

/** Il foglio che torna dalla ditta: `prezzi` per Rif., e con `cancellaRif` la colonna svuotata a mano. */
async function compilato(
  prezzi: Record<string, number | string>,
  opzioni: { cancellaRif?: boolean; note?: Record<string, string> } = {},
): Promise<File> {
  const partenza = await fileFoglioRichiesta(richiesta, azienda);
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await partenza.arrayBuffer());
  const foglio = libro.getWorksheet("Offerta");
  if (!foglio) throw new Error("manca il foglio Offerta");
  const colonna = (etichetta: string) => INTESTAZIONI_OFFERTA.indexOf(etichetta) + 1;
  foglio.eachRow((riga) => {
    const rif = String(riga.getCell(colonna("Rif.")).value ?? "");
    const prezzo = prezzi[rif];
    if (prezzo === undefined) return;
    riga.getCell(colonna("Prezzo unitario €")).value = prezzo;
    if (opzioni.note?.[rif]) riga.getCell(colonna("Note della ditta")).value = opzioni.note[rif];
    if (opzioni.cancellaRif) riga.getCell(colonna("Rif.")).value = null;
  });
  const buffer = await libro.xlsx.writeBuffer();
  return new File([buffer], "offerta-alfa.xlsx", { type: partenza.type });
}

describe("il foglio della richiesta d'offerta, andata e ritorno", () => {
  it("riporta i prezzi identici a come la ditta li ha scritti, numeri o testo all'italiana", async () => {
    const esito = await leggiOffertaDaFile(
      await compilato({ v1: 18.75, v2: "12,40", v3: "1.250,00" }, { note: { v3: "escluso il montaggio" } }),
      richiesta,
    );
    expect(esito.errore).toBeNull();
    expect(esito.prezzi).toEqual({ v1: 18.75, v2: 12.4, v3: 1250 });
    expect(esito.abbinate).toBe(3);
    expect(esito.scoperte).toBe(0);
    expect(esito.avvisi).toEqual([]);
    expect(esito.note.v3).toBe("escluso il montaggio");
    // Il totale che la ditta vede nel foglio e quello che calcoliamo noi devono essere lo stesso numero.
    const nostro = richiesta.righe.reduce((tot, r) => tot + r.quantita * esito.prezzi[r.id], 0);
    expect(Math.round(nostro * 100) / 100).toBe(Math.round((10 * 18.75 + 120.5 * 12.4 + 1250) * 100) / 100);
  });

  it("il prezzo con più decimali arriva al centesimo, lo dice, ed è un prezzo che il modulo accetta", async () => {
    // Il caso che rompeva tutto: la ditta calcola il prezzo nel foglio (=1000/120) o scrive 0,375.
    // Excel le mostra «8,33» e «0,38», noi leggevamo il valore pieno e poi il campo dell'offerta lo
    // rifiutava in silenzio, con «Salva offerta» spento e nessuna spiegazione.
    const esito = await leggiOffertaDaFile(await compilato({ v1: 1000 / 120, v2: 0.375, v3: 1250 }), richiesta);
    expect(esito.errore).toBeNull();
    expect(esito.prezzi).toEqual({ v1: 8.33, v2: 0.38, v3: 1250 });
    expect(esito.avvisi).toEqual([
      expect.stringMatching(/Scavo di sbancamento.*arrotondato a 8,33.*al centesimo/),
      expect.stringMatching(/Massetto alleggerito.*arrotondato a 0,38/),
    ]);
    // E sono prezzi che il modulo «Registra offerta» accetta davvero: è lì che si fermava.
    for (const prezzo of Object.values(esito.prezzi)) {
      expect(parseAssignmentAmount(String(prezzo).replace(".", ","), 2)).toBe(prezzo);
    }
  });

  it("un prezzo su una sola voce lascia le altre scoperte, senza inventare nulla", async () => {
    const esito = await leggiOffertaDaFile(await compilato({ v2: 12.4 }), richiesta);
    expect(esito.prezzi).toEqual({ v2: 12.4 });
    expect(esito.abbinate).toBe(1);
    expect(esito.scoperte).toBe(2);
  });

  it("regge anche se la ditta ha svuotato la colonna «Rif.»: la voce con la sottofase si ritrova dal nome", async () => {
    const esito = await leggiOffertaDaFile(await compilato({ v1: 18.75, v2: 12.4, v3: 1250 }, { cancellaRif: true }), richiesta);
    expect(esito.errore).toBeNull();
    expect(esito.prezzi).toEqual({ v1: 18.75, v2: 12.4, v3: 1250 });
  });

  it("il foglio appena generato, senza un prezzo, non diventa un'offerta vuota", async () => {
    const esito = await leggiOffertaDaFile(await fileFoglioRichiesta(richiesta, azienda), richiesta);
    expect(esito.prezzi).toEqual({});
    expect(esito.errore).toBeTruthy();
  });
});
