/**
 * Lettore dei computi in Excel (.xlsx) nel browser: niente AI, niente costo, niente caricamento.
 *
 * Le regole di lettura stanno in `_shared/computoGriglia.ts`, le stesse che usa l'edge function:
 * qui c'è solo il pezzo che trasforma un foglio di `exceljs` in una griglia di celle. `exceljs` si
 * importa al momento della lettura, così non entra nel bundle principale.
 */
export * from "../../../supabase/functions/_shared/computoGriglia";
import {
  CELLA_VUOTA, MESSAGGIO_XLS, NON_COMPUTO, computoDaGriglia, trovaIntestazione, valoreCella, type Cella,
} from "../../../supabase/functions/_shared/computoGriglia";
import type { ComputoStrutturato } from "./computoStrutturato";

/** Un foglio di exceljs come griglia: le celle coperte da una cella unita sono vuote, salvo `testoUnito`. */
function grigliaDelFoglio(foglio: import("exceljs").Worksheet): Cella[][] {
  const colonne = foglio.columnCount;
  const righe: Cella[][] = [];
  for (let r = 1; r <= foglio.rowCount; r++) {
    const riga = foglio.getRow(r);
    const celle: Cella[] = [];
    for (let c = 1; c <= colonne; c++) {
      const cella = riga.getCell(c);
      const coperta = cella.isMerged && cella.master.address !== cella.address;
      const v = valoreCella(cella.master.value);
      celle.push(coperta
        ? { ...CELLA_VUOTA, testoUnito: v.testo }
        : { testo: v.testo, testoUnito: v.testo, numero: v.numero, formulaSenzaRisultato: v.formula, grassetto: !!cella.font?.bold });
    }
    righe.push(celle);
  }
  return righe;
}

export async function leggiComputoExcel(dati: ArrayBuffer): Promise<ComputoStrutturato> {
  // I vecchi .xls e gli Excel protetti da password sono contenitori OLE, non zip.
  const firma = new Uint8Array(dati.slice(0, 4));
  if (firma[0] === 0xd0 && firma[1] === 0xcf) throw new Error(`${MESSAGGIO_XLS} Se è protetto da password, togli prima la password.`);
  if (firma[0] !== 0x50 || firma[1] !== 0x4b) throw new Error("Il file non è un foglio Excel leggibile: aprilo in Excel e salvalo come .xlsx.");

  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(new Uint8Array(dati) as unknown as ArrayBuffer);
  } catch {
    throw new Error("Il file non è un foglio Excel leggibile: aprilo in Excel e salvalo come .xlsx.");
  }
  const fogli = libro.worksheets.filter(f => f.state === "visible" || !f.state);
  let errore: Error | null = null;
  for (const [i, foglio] of fogli.entries()) {
    try {
      const griglia = grigliaDelFoglio(foglio);
      const computo = computoDaGriglia(griglia);
      const colonna = trovaIntestazione(griglia)?.colonne.descrizione;
      const letteraColonna = (indice: number) => {
        let n = indice + 1, nome = "";
        while (n > 0) { n--; nome = String.fromCharCode(65 + n % 26) + nome; n = Math.floor(n / 26); }
        return nome;
      };
      computo.voci = computo.voci.map(v => {
        const riga = /^riga tabella (\d+)$/.exec(v.provenienza_documentale?.posizione ?? "")?.[1];
        return { ...v, provenienza_documentale: { ...v.provenienza_documentale, foglio: foglio.name,
          ...(riga && colonna !== undefined ? { cella: `${letteraColonna(colonna)}${riga}` } : {}) } };
      });
      const altri = fogli.slice(i + 1).filter(f => trovaIntestazione(grigliaDelFoglio(f))).map(f => f.name);
      if (altri.length) computo.avvisi.push(`Ho letto il foglio «${foglio.name}»; anche ${altri.map(n => `«${n}»`).join(", ")} ${altri.length === 1 ? "sembra" : "sembrano"} un computo e non ${altri.length === 1 ? "è stato letto" : "sono stati letti"}.`);
      return computo;
    } catch (e) {
      errore ??= e instanceof Error ? e : null;
    }
  }
  throw errore ?? new Error(`${NON_COMPUTO}: il file non ha fogli con dei dati.`);
}
