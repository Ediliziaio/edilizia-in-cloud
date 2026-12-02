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
function grigliaDelFoglio(foglio: import("exceljs").Worksheet, zeri = new Set<string>()): Cella[][] {
  const colonne = foglio.columnCount;
  const righe: Cella[][] = [];
  for (let r = 1; r <= foglio.rowCount; r++) {
    const riga = foglio.getRow(r);
    const celle: Cella[] = [];
    for (let c = 1; c <= colonne; c++) {
      const cella = riga.getCell(c);
      const coperta = cella.isMerged && cella.master.address !== cella.address;
      const letto = valoreCella(cella.master.value);
      const v = letto.formula && zeri.has(cella.master.address) ? {testo: "0", numero: 0, formula: false} : letto;
      celle.push(coperta
        ? { ...CELLA_VUOTA, testoUnito: v.testo }
        : { testo: v.testo, testoUnito: v.testo, numero: v.numero, formulaSenzaRisultato: v.formula, grassetto: !!cella.font?.bold });
    }
    righe.push(celle);
  }
  return righe;
}

/** ExcelJS drops cached numeric zero from formula values. Restore only explicit <v>0</v>;
 * an absent/empty cache stays unknown, and no formula is executed. */
export function zeriFormulaSalvati(xml: string): Set<string> {
  const zeros=new Set<string>();
  const attr=(s:string,key:string)=>new RegExp(`(?:^|\\s)${key}=["']([^"']*)["']`).exec(s)?.[1];
    for(const cell of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (!cell[2]) continue;
      const address=attr(cell[1],'r');const type=attr(cell[1],'t');
      if(address&&(!type||type==='n')&&/<f(?:\s|>)/.test(cell[2])&&/<v>\s*[+-]?0(?:\.0*)?\s*<\/v>/.test(cell[2])) zeros.add(address);
    }
  return zeros;
}

async function zeriSalvati(dati: ArrayBuffer): Promise<Map<number, Set<string>>> {
  const JSZip=(await import('jszip')).default; const zip=await JSZip.loadAsync(new Uint8Array(dati));
  const book=await zip.file('xl/workbook.xml')?.async('string')??'';
  const rels=await zip.file('xl/_rels/workbook.xml.rels')?.async('string')??'';
  const attr=(s:string,key:string)=>new RegExp(`(?:^|\\s)${key}=["']([^"']*)["']`).exec(s)?.[1];
  const targets=new Map([...rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)].map(m=>[attr(m[1],'Id'),attr(m[1],'Target')]));
  const result=new Map<number,Set<string>>();
  for(const sheet of book.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const id=Number(attr(sheet[1],'sheetId')); const target=targets.get(attr(sheet[1],'r:id'));
    if(!Number.isInteger(id)||!target||! /^(?:\/?xl\/)?worksheets\/[A-Za-z0-9._-]+\.xml$/.test(target)) continue;
    const path=target.startsWith('/xl/')?target.slice(1):target.startsWith('xl/')?target:`xl/${target}`;
    const xml=await zip.file(path)?.async('string')??'';const zeros=zeriFormulaSalvati(xml);
    result.set(id,zeros);
  }
  return result;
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
  const zeri = await zeriSalvati(dati);
  const fogli = libro.worksheets.filter(f => f.state === "visible" || !f.state);
  let errore: Error | null = null;
  for (const [i, foglio] of fogli.entries()) {
    try {
      const griglia = grigliaDelFoglio(foglio, zeri.get(foglio.id));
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
      const altri = fogli.slice(i + 1).filter(f => trovaIntestazione(grigliaDelFoglio(f, zeri.get(f.id)))).map(f => f.name);
      if (altri.length) computo.avvisi.push(`Ho letto il foglio «${foglio.name}»; anche ${altri.map(n => `«${n}»`).join(", ")} ${altri.length === 1 ? "sembra" : "sembrano"} un computo e non ${altri.length === 1 ? "è stato letto" : "sono stati letti"}.`);
      return computo;
    } catch (e) {
      errore ??= e instanceof Error ? e : null;
    }
  }
  throw errore ?? new Error(`${NON_COMPUTO}: il file non ha fogli con dei dati.`);
}
