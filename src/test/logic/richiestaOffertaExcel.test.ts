import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  INTESTAZIONI_OFFERTA, fileFoglioRichiesta, libroFoglioRichiesta, nomeFoglioRichiesta,
} from "@/lib/subappaltatori/richiestaOffertaExcel";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";
import type { AziendaDocumento } from "@/lib/documentiOperativi/modello";

const azienda = { id: "az1", name: "Edile Prova Srl" } as AziendaDocumento;
const dati: RichiestaDaLavorazioni = {
  id: "abcdef12-0000-0000-0000-000000000000", dittaId: "d1", ditta: "Ditta Rossi", commessa: "C 12/26",
  periodo: { dal: null, al: null }, creataIl: "2026-11-01T10:00:00Z", luogo: "Via Roma 1", scadenza: "2026-12-15",
  righe: [
    { id: "v:1|a", ambito: "v:1", fase: "Demolizioni", sottofase: null, descrizione: "Demolizione tramezzi", quantita: 12.5, unita: "m2", comprende: "posa" },
    { id: "v:2|b", ambito: "v:2", fase: "Impianti", sottofase: "Elettrico", descrizione: "Punti luce", quantita: 30, unita: null, comprende: "fornitura_e_posa" },
  ],
};

async function leggi() {
  const libro = await libroFoglioRichiesta(dati, azienda);
  const f = libro.getWorksheet("Offerta")!;
  let rigaInt = 0;
  f.eachRow((r, n) => { if (r.getCell(1).value === "Rif.") rigaInt = n; });
  return { libro, f, rigaInt };
}

describe("foglio da compilare della richiesta d'offerta", () => {
  it("ha le intestazioni esatte, nell'ordine", async () => {
    const { f, rigaInt } = await leggi();
    expect(rigaInt).toBeGreaterThan(0);
    expect((f.getRow(rigaInt).values as unknown[]).slice(1)).toEqual([...INTESTAZIONI_OFFERTA]);
    expect(f.views[0]).toMatchObject({ state: "frozen", ySplit: rigaInt });
  });

  it("scrive una riga per voce con Rif., quantità numerica e formula dell'importo", async () => {
    const { f, rigaInt } = await leggi();
    dati.righe.forEach((riga, i) => {
      const r = f.getRow(rigaInt + 1 + i);
      expect(r.getCell(1).value).toBe(riga.id);
      expect(r.getCell(5).value).toBe(riga.quantita);
      expect(typeof r.getCell(5).value).toBe("number");
      expect(r.getCell(5).numFmt).toBe("#,##0.000");
      expect(r.getCell(7).value).toBeNull();
      // Due decimali almeno, ma senza nascondere quelli in più che la ditta scrive o calcola.
      expect(r.getCell(7).numFmt).toBe("#,##0.00##");
      const n = rigaInt + 1 + i;
      expect((r.getCell(8).value as { formula: string }).formula).toBe(`IF(N(G${n})=0,0,E${n}*G${n})`);
    });
    expect(f.getRow(rigaInt + 1).getCell(4).value).toBe("solo posa");
    expect(f.getRow(rigaInt + 2).getCell(3).value).toContain("Elettrico");
  });

  it("chiude con la riga Totale che somma gli importi", async () => {
    const { f, rigaInt } = await leggi();
    const t = f.getRow(rigaInt + dati.righe.length + 1);
    expect(t.getCell(3).value).toBe("Totale");
    expect((t.getCell(8).value as { formula: string }).formula).toBe(`SUM(H${rigaInt + 1}:H${rigaInt + dati.righe.length})`);
  });

  it("sblocca solo prezzo e note", async () => {
    const { f, rigaInt } = await leggi();
    for (let i = 1; i <= dati.righe.length; i++) {
      const r = f.getRow(rigaInt + i);
      for (let c = 1; c <= INTESTAZIONI_OFFERTA.length; c++) {
        const sbloccata = r.getCell(c).protection?.locked === false;
        expect(sbloccata).toBe(c === 7 || c === 9);
      }
    }
    // `sheetProtection` esiste nel file ma non nei tipi di exceljs.
    expect((f as unknown as { sheetProtection?: unknown }).sheetProtection).toBeTruthy();
  });

  it("ha il foglio Istruzioni, il nome file giusto e si rilegge", async () => {
    const { libro } = await leggi();
    expect(libro.getWorksheet("Istruzioni")).toBeTruthy();
    expect(nomeFoglioRichiesta(dati)).toBe("richiesta-offerta-C-12-26-SUB-ABCDEF12-da-compilare.xlsx");
    const file = await fileFoglioRichiesta(dati, azienda);
    expect(file.name).toBe(nomeFoglioRichiesta(dati));
    const riletto = new ExcelJS.Workbook();
    await riletto.xlsx.load(await file.arrayBuffer());
    expect(riletto.getWorksheet("Offerta")).toBeTruthy();
  });
});
