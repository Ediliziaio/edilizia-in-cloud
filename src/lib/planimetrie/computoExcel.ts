import type { ComputoPlanimetriaExport } from "./computoPlanimetriaExport";
import { importiLavorazioni } from "./studioImmobiliare";

type Valore = string | number | null;
const euro = '#,##0.00 "€"';

/** Fotografia della versione salvata. Celle numeriche, campi ignoti vuoti, opzioni fuori totale. */
export async function computoExcel(c: ComputoPlanimetriaExport) {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Edilizia in Cloud";
  const prezzi = c.includiPrezzi === true;
  function foglio(nome: string, titoli: string[], larghezze: number[], valuta: number[] = []) {
    const ws = libro.addWorksheet(nome, {
      views: [{ state: "frozen", ySplit: 3, xSplit: 1 }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:3" },
    });
    larghezze.forEach((v,i) => { ws.getColumn(i+1).width = v; });
    for (const n of [1,2]) {
      ws.mergeCells(n,1,n,titoli.length);
      const cella = ws.getCell(n,1);
      cella.value = n === 1 ? c.titolo + " · " + c.variante + " · v" + c.versione
        : [c.preliminare ? "BOZZA PRELIMINARE" : "Computo metrico", c.modoImpianti === "integrazione" ? "Integrazione reti" : "Rifacimento reti", prezzi ? "Importi senza IVA · opzioni escluse" : "Solo quantità"].join("   |   ");
      cella.font = { bold: true, color: { argb: "FF15365A" }, size: n===1 ? 14 : 10 };
      ws.getRow(n).height = 24;
    }
    const testa = ws.addRow(titoli);
    testa.height = 28;
    testa.eachCell(cella => {
      cella.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF183B5F" } };
      cella.font = { bold:true, color: {argb:"FFFFFFFF"} };
    });
    return (valori: Valore[]) => {
      const r = ws.addRow(valori);
      r.height = 36;
      r.eachCell((cella,i) => {
        cella.alignment = { vertical:"middle", wrapText:true };
        if (typeof cella.value === "number") cella.numFmt = valuta.includes(i) ? euro : "#,##0.00";
        if (r.number%2===0) cella.fill = { type:"pattern", pattern:"solid", fgColor:{argb:"FFF0F6FA"} };
      });
    };
  }
  const sintesi = foglio("Riepilogo",["Capitolo","Voci","Da misurare",...(prezzi ? ["Da quotare","Importo quotato"] : [])],
    [52,12,17,...(prezzi ? [16,24] : [])],[5]);
  const voce = foglio("Computo",["Lavorazione","Capitolo","Piano","Ambiente o gruppo","Elemento","Codice","U.M.","Quantità","Verifica","Indicativa","Criterio","Opzione",
    ...(prezzi ? ["Prezzo unitario","Importo","Fonte","Tariffa"] : [])],
    [44,26,20,24,24,25,10,14,24,14,46,12,...(prezzi ? [19,19,24,24] : [])],[13,14]);
  const superficie = foglio("Ambienti",["Ambiente","Piano","Tipo","Superficie m²","Perimetro m","Stato"],[32,24,16,19,18,24]);
  const verifica = foglio("Verifiche",["Tipo","Dettaglio"],[26,95]);
  const tutte = c.capitoli.flatMap(g=>g.righe);
  const perAmbiente = foglio("Per ambiente", ["Piano","Ambiente o gruppo","Tipo","Opzione","Voci","Da misurare",
    ...(prezzi ? ["Da quotare","Importo quotato"] : [])], [22,36,22,14,12,16,...(prezzi ? [16,24] : [])], [8]);
  const nomi = new Map((c.riferimentiStampa ?? []).filter(r => r.tipo === "locale")
    .map(r => [JSON.stringify([r.livelloId,r.fatto,r.id]), r.nome]));
  const gruppi = new Map<string, { nome: string; locale: boolean; righe: typeof tutte }>();
  for (const r of tutte) {
    const locale = r.riferimento?.tipo === "locale";
    const rif = JSON.stringify([r.livelloId,!!r.riferimento?.fatto,r.riferimento?.id]);
    const chiave = JSON.stringify([r.livelloId,locale,locale ? rif : r.gruppo,!!r.aParte]);
    const gruppo = gruppi.get(chiave);
    if (gruppo) gruppo.righe.push(r);
    else gruppi.set(chiave,{nome: (locale && nomi.get(rif)) || r.gruppo, locale, righe:[r]});
  }
  for (const {nome,locale,righe} of gruppi.values()) {
    const prima = righe[0];
    const tot = importiLavorazioni(righe);
    perAmbiente([prima.piano,nome,locale ? "Ambiente" : "Gruppo",prima.aParte ? "Sì" : "No",
      righe.length,tot.daMisurare,...(prezzi ? [tot.daQuotare,tot.importo] : [])]);
  }
  const riepiloga = (nome:string, righe:typeof tutte) => {
    const tot = importiLavorazioni(righe);
    sintesi([nome,righe.length,tot.daMisurare,...(prezzi ? [tot.daQuotare,tot.importo] : [])]);
  };
  for (const g of c.capitoli) {
    riepiloga(g.nome,g.righe.filter(r=>!r.aParte));
    for (const r of g.righe) {
      const prezzo = prezzi && r.prezzo?.unita === r.unita ? r.prezzo : undefined;
      const stato = r.quantita === null ? "Da misurare" : r.misuraConfermata ? "Manuale" : r.stimata ? "Stimata" : "Da progetto";
      voce([r.descrizione,g.nome,r.piano,r.gruppo,r.riferimento?.id ?? null,r.id,r.unita,r.quantita,stato,r.quantitaIndicativa ?? null,r.criterio,r.aParte?"Sì":"No",
        ...(prezzi ? [prezzo?.importo ?? null,prezzo && r.quantita !== null ? importiLavorazioni([r]).importo : null,prezzo?.fonte ?? null,prezzo?.tariffa ?? null] : [])]);
      if (r.quantita === null) verifica(["Da misurare",r.piano+" · "+r.descrizione]);
      if (prezzi && !prezzo) verifica(["Da quotare",r.piano+" · "+r.descrizione]);
    }
  }
  riepiloga("Totale senza opzioni",tutte.filter(r=>!r.aParte));
  if (tutte.some(r=>r.aParte)) riepiloga("Opzioni separate",tutte.filter(r=>r.aParte));
  for (const s of c.superfici) superficie([s.nome,s.piano,s.interno?"Interno":"Esterno",s.area,s.perimetro,s.indicativa?"Indicativa":"Da progetto"]);
  for (const a of c.avvisi) verifica(["Avviso",a]);
  for (const ws of libro.worksheets.slice(1)) ws.autoFilter = {from:{row:3,column:1},to:{row:ws.rowCount,column:ws.columnCount}};
  return new Uint8Array(await libro.xlsx.writeBuffer());
}
