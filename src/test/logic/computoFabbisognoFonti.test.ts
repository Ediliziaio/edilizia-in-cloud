import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { leggiComputoCsv } from "@/lib/computo/tabelleDocumento";
import { leggiComputoExcel } from "@/lib/computo/computoExcel";
import { daComputoStrutturato } from "@/lib/computo/importaVoci";
import { PROMPT_SCOMPOSIZIONI, pulisciScomposizioni } from "../../../supabase/functions/_shared/distintaAI";

describe("Locator conservati dai lettori reali, senza AI", () => {
  it("CSV: posizione della riga logica con virgolette, senza inventare una pagina", () => {
    const c = leggiComputoCsv('N.;Descrizione;U.M.;Quantità;Prezzo;Importo\n1;"Fornitura di cemento\nCEM II";kg;100,00;0,35;35,00\n');
    const [v] = daComputoStrutturato(c, "computo.csv").voci;
    expect(v.provenienza_documentale).toEqual({ file: "computo.csv", posizione: "riga tabella 2" });
    expect(c.voci[0].quantita).toBe(100);
  });
  it("Excel: foglio e cella effettivi della descrizione, anche con una riga vuota", async () => {
    const libro = new ExcelJS.Workbook(); const f = libro.addWorksheet("Materiali piano 1");
    f.addRow([]); f.addRow(["N.", "Descrizione", "U.M.", "Quantità", "Prezzo", "Importo"]);
    f.addRow([1, "Fornitura cemento CEM II", "kg", 100, 0.35, 35]);
    const raw = await libro.xlsx.writeBuffer();
    const c = await leggiComputoExcel(new Uint8Array(raw as ArrayBuffer).buffer);
    const [v] = daComputoStrutturato(c, "computo.xlsx").voci;
    expect(v.provenienza_documentale).toEqual({ file: "computo.xlsx", foglio: "Materiali piano 1", cella: "B3", posizione: "riga tabella 3" });
  });
  it("PDF: conserva la pagina già letta senza dedurla dal numero della voce", () => {
    const c = leggiComputoCsv("N.;Descrizione;U.M.;Quantità;Prezzo;Importo\n1;Cemento;kg;100;0,35;35");
    c.voci[0].pagina = 7; c.voci[0].provenienza_documentale = undefined;
    expect(daComputoStrutturato(c, "computo.pdf").voci[0].provenienza_documentale).toEqual({ file: "computo.pdf", pagina: 7 });
  });
});

describe("Proposte AI validate senza chiamare provider", () => {
  it("il prompt richiede sfridi documentati, senza percentuali universali", () => {
    expect(PROMPT_SCOMPOSIZIONI).toContain("Non applicare percentuali universali");
    expect(PROMPT_SCOMPOSIZIONI).not.toContain("5-10 per cavi");
  });
  it.each([-1, 200, "Infinity", "banana"])("sfrido non valido %s: non viene corretto silenziosamente", sfrido => {
    const [p] = pulisciScomposizioni({ scomposizioni: [{ voce_id: "a", stato: "proposta", componenti: [{ descrizione: "Malta", unita_misura: "kg", quantita_per_unita: 20, sfrido_percentuale: sfrido }] }] }, ["a"]);
    expect(p.stato).toBe("dati_mancanti"); expect(p.componenti).toEqual([]);
  });
});
