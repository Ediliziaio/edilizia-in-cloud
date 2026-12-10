import { leggiPreventivoPdf } from './computoPreventivoPdf.ts';
import { computoSenzaIntestazione } from './computoSenzaIntestazione.ts';
import type { Cella } from './computoGriglia.ts';
import type { PdfPaginaPosizionata, PdfPezzoTesto } from "./computoPrimusPdf.ts";
import type { ComputoStrutturato, ComputoVoceStrutturata } from "./computoStrutturato.ts";
import { completaFasiComputo } from "./computoFasiOperative.ts";
import { completaDescrizioniTariffarie, perimetroComputoPdf } from "./computoPdfContesto.ts";
import { leggiPdfSottovoci } from "./computoPdfSottovoci.ts";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const testo = (r: PdfPezzoTesto[]) => r.map(p => p.text.trim()).filter(Boolean).join(" ");
const numero = (s: string): number | null => {
  let t = s.replace(/€/g, "").replace(/\s+/g, "");
  if (!/^[+-]?\d[\d.,]*$/.test(t)) return null;
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
function righe(items: PdfPezzoTesto[]) {
  const out: PdfPezzoTesto[][] = [];
  for (const p of items.filter(p => p.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const r = out.at(-1);
    if (!r || Math.abs(r[0].y - p.y) > 1.8) out.push([p]); else r.push(p);
  }
  return out.map(r => r.sort((a, b) => a.x - b.x));
}
const UM = /^(?:m[²³23]|m[qcl]|m|kg|ton|t|q|cad(?:\.|[./]mese)?|cad\/me|n\.?|nr\.?|pz|h|ora|ore|acorpo|corpo|m[²2q]\/mese|m[²2q]xcm|100kg)$/i;
const eUnita = (s: string) => UM.test(s.replace(/\s+/g, ""));
const CODE = /(?:[A-Z]\.\d+(?:\.\d+)*(?:\(\d+\))?(?:\/[a-z0-9]+|_[a-z]+)?|[A-Z]\s+\d+(?:\.\d+)+(?:\.[a-z]\b|\s+[a-z]\b)?)/i;
const CODICE_CELLA = /^(?=[A-Z0-9._/()-]*\d)[A-Z0-9]+(?:[._/-][A-Z0-9]+)+(?:\(\d+\))?$/i;

/** Headerless printed worksheets retain right-aligned numeric columns, including intermediate factors. */
function leggiFoglioStampato(pagine: PdfPaginaPosizionata[]): ComputoStrutturato | null {
  const lines=pagine.flatMap(pg=>righe(pg.items).map(items=>({items,page:pg.page})));
  const edges:number[]=[];
  for(const {items} of lines) for(const item of items) if(numero(item.text)!=null) {
    if(item.right==null) return null;
    if(!edges.some(x=>Math.abs(x-item.right!)<2.5)) edges.push(item.right);
  }
  edges.sort((a,b)=>a-b); if(edges.length<3 || edges.length>25) return null;
  const grids:Cella[][]=[];
  for(const {items} of lines) {
    const values=items.filter(x=>numero(x.text)!=null);
    const first=values.length?Math.min(...values.map(x=>x.x)):Infinity;
    const last=values.length?Math.max(...values.map(x=>x.right!)):-Infinity;
    const cells:Cella[]=Array.from({length:edges.length+2},():Cella=>({testo:'',testoUnito:'',numero:null,formulaSenzaRisultato:false,grassetto:false}));
    const desc=testo(items.filter(x=>numero(x.text)==null && x.x<first)); cells[0]={...cells[0],testo:desc,testoUnito:desc};
    for(const item of values) {
      const col=edges.findIndex(x=>Math.abs(x-item.right!)<2.5)+1;
      if(!col || cells[col].numero!=null) return null;
      cells[col]={...cells[col],testo:item.text,testoUnito:item.text,numero:numero(item.text)};
    }
    const notes=testo(items.filter(x=>numero(x.text)==null && x.x>last && values.length>0));
    cells[cells.length-1]={...cells[cells.length-1],testo:notes,testoUnito:notes};grids.push(cells);
  }
  const result=computoSenzaIntestazione(grids);if(!result) return null;
  result.formato='tabellare_pdf';
  for(const row of result.voci) {
    const n=Number(row.provenienza_documentale?.posizione?.match(/(\d+)$/)?.[1])-1;
    row.pagina=lines[n]?.page??null;
    row.provenienza_documentale={posizione:row.provenienza_documentale?.posizione,...(row.pagina?{pagina:row.pagina}:{})};
  }
  return result;
}

/**
 * Tabelle con U.M., quantità, prezzo e importo in colonne distinte.
 * Ogni riga viene accettata solo quando tutte le colonne numeriche sono leggibili.
 * I riepiloghi, senza quantità e prezzo, non diventano una seconda lista di lavori.
 */
export function leggiPdfTabellare(pagine: PdfPaginaPosizionata[], diagnostica?: (d: { voci: ComputoVoceStrutturata[]; totale: number | null }) => void): ComputoStrutturato | null {
  if (!pagine.slice(0, 3).some(p => /computo metrico/i.test(testo(p.items)))) return leggiPreventivoPdf(pagine) ?? leggiFoglioStampato(pagine);
  const sottovoci = leggiPdfSottovoci(pagine);
  if (sottovoci) return sottovoci;
  const perimetro = perimetroComputoPdf(pagine);
  pagine = perimetro.pagine;
  const voci: ComputoVoceStrutturata[] = [], avvisi: string[] = [];
  let corrente: { numero: string; codice: string; descrizioni: string[]; base: string; pagina: number; capitolo: string | null } | null = null;
  let capitolo: string | null = null, totale: number | null = null, sicurezza = false;
  let colonne: { q: number; p: number; i: number; qx: number; ordx: number; codiceFine: number | null } | null = null;
  for (const pg of pagine) {
    if (perimetro.pagineSicurezza?.includes(pg.page)) { capitolo = "Oneri sicurezza"; sicurezza = true; }
    const q = pg.items.find(p => /^quantita['’]?$/i.test(norm(p.text)));
    const p = q && pg.items.find(p => p.x > q.x && Math.abs(p.y - q.y) < 60 && /^(?:prezzo|prezzo unitario|unitario)$/i.test(norm(p.text)));
    const i = q && pg.items.find(x => x.x > (p ? p.x : q.x) && Math.abs(x.y - q.y) < 60 && /^(?:importo|totale|totale per lavori)$/i.test(norm(x.text)));
    if (q && p && i) {
      const centro = (x: PdfPezzoTesto) => (x.x + (x.right ?? x.x + x.text.length * 4)) / 2;
      const ordine = pg.items.find(x => /^(?:n\.|n\.r\.|numero(?: d.ordine)?)$/i.test(x.text.trim()));
      const codice = pg.items.find(x => Math.abs(x.y - q.y) < 60 && /^(?:codice|art\.)$/i.test(x.text.trim()));
      const descr = codice && pg.items.find(x => x.x > codice.x && Math.abs(x.y - q.y) < 60 && /^descrizione\b/i.test(x.text.trim()));
      const um = pg.items.find(x => x.x < q.x && Math.abs(x.y - q.y) < 60 && /^u\.?m\.?$/i.test(x.text.trim()));
      colonne = { q: um ? um.x - 5 : q.x - 65, p: (centro(q) + centro(p)) / 2, i: (centro(p) + centro(i)) / 2, qx: q.x,
        ordx: ordine ? ordine.x + 10 : Math.min(100, q.x - 120), codiceFine: codice && descr ? (centro(codice) + descr.x) / 2 : null };
    }
    if (!colonne) continue;
    for (const r of righe(pg.items)) {
      const tutti = testo(r), sinistra = r.filter(p => p.x < colonne!.q);
      const sx = testo(sinistra);
      const valori = r.flatMap(p => { const n = numero(p.text); return n == null ? [] : [{ x: p.x, n }]; });
      const qs = valori.filter(n => n.x >= colonne!.q && n.x < colonne!.p);
      const ps = valori.filter(n => n.x >= colonne!.p && n.x < colonne!.i);
      const is = valori.filter(n => n.x >= colonne!.i);
      const haTotale = qs.length === 1 && ps.length === 1 && is.length === 1;
      if (!haTotale && /^(?:totale(?: per lavorazioni opere| opere| euro)?|(?:ImpC )?Sommano)\s*$/i.test(sx) && is.length) totale = is.at(-1)!.n;
      if (!haTotale && /^(?:(?:A6|ImpC|TA|A\+B\+C)\s+)?(?:TOTALE PER LAVORAZIONI OPERE|TOTALE OPERE|TOTALE LAVORI|IMPORTO(?: TOTALE DEI)? LAVORI|IMPORTO CONTRATTUALE NETTO|AMMONTARE COMPLESSIVO INTERVENTO)\b/i.test(tutti) && valori.length) totale = valori.at(-1)!.n;
      const cap = /^(?:LM\d*|LC\d*|OS(?:\.\d+\.[a-z])?)\s+(.+)/i.exec(sx);
      const titolo = sinistra.length > 0 && /[A-ZÀ-Ü]{3}/.test(sx) && sx === sx.toUpperCase()
        && !/COMPUTO|DESCRIZIONE|NUMERO|ORDINE|QUANTIT|IMPORT|PREZZO|EURO|RIPORT|SOMMANO|TOTALE|FATTORI|DIMENSIONI/.test(sx);
      if (!haTotale && (cap || (titolo && is.length === 1 && !qs.length && !ps.length))) {
        capitolo = cap ? cap[1].trim() : sx;
        if (cap) sicurezza = /^OS/i.test(sx);
        else if (/sicurezza|apprestamenti|misure preventive|protezione collettiva/i.test(sx)) sicurezza = true;
      }
      const primo = sinistra[0], ord = primo && (/^(?:Nr\.?|N\.R\.?)\s*(\d+)$/i.exec(primo.text.trim())?.[1] ?? (/^\d{1,4}$/.test(primo.text.trim()) ? primo.text.trim() : null));
      // Codes are read from the printed code column, never from cable dimensions or standards in the description.
      const codice = colonne.codiceFine != null
        ? sinistra.find(p => p.x >= colonne!.ordx && p.x < colonne!.codiceFine! && CODICE_CELLA.test(p.text.trim()))?.text.trim() ?? ""
        : sx.match(CODE)?.[0] ?? "";
      if (ord && primo.x < colonne.ordx) {
        corrente = { numero: ord, codice, descrizioni: [], base: "", pagina: pg.page, capitolo };
      }
      if (corrente && codice && !/^Sommano/i.test(sx)
        && (!corrente.codice || codice.startsWith(corrente.codice + "."))) corrente.codice = codice;
      if (haTotale && corrente) {
        const riferimentoAnalisi = /^Sommano\s+(Vedi analisi\s*\d+)\b/i.exec(sx);
        if (riferimentoAnalisi) corrente.codice = riferimentoAnalisi[1].replace(/\s+/g, " ");
        const riferimentoTariffa = /^Sommano\s+(\S+)/i.exec(sx)?.[1];
        if (riferimentoTariffa && CODICE_CELLA.test(riferimentoTariffa)) corrente.codice = riferimentoTariffa;
        let unita = r.find(p => p.x < qs[0].x && eUnita(p.text.trim().replace(/^Sommano\s+/i, "")))?.text.trim().replace(/^Sommano\s+/i, "")
          ?? /\bSommano\s+([a-z²³.]+)\s*$/i.exec(sx)?.[1]?.replace(/\.$/, "") ?? null;
        if (!unita) {
          const fine = r.find(p => /^(?:cm|\/mese)$/.test(p.text.trim()) && p.x < qs[0].x);
          const prima = fine && pg.items.find(p => Math.abs(p.x - fine.x) < 2 && p.y - fine.y > 9 && p.y - fine.y < 14
            && /^(?:m[²2q]\s*x|m[²2q]|cad)$/.test(p.text.trim()));
          if (fine && prima && eUnita(prima.text + fine.text)) unita = prima.text.trim() + " " + fine.text.trim();
        }
        // Some tables wrap «a corpo» inside the U.M. cell: quantity and price align with «a».
        if (!unita) {
          const a = r.find(p => p.x >= colonne!.q && p.x < qs[0].x && p.text.trim() === "a");
          const corpo = a && pg.items.find(p => p.text.trim() === "corpo" && Math.abs((p.x + (p.right ?? p.x)) / 2 - (a.x + (a.right ?? a.x)) / 2) < 8 && a.y - p.y > 0 && a.y - p.y < 15);
          if (corpo) unita = "a corpo";
        }
        if (!unita || !eUnita(unita)) { avvisi.push("Pagina " + pg.page + ": unità non leggibile nella voce " + corrente.numero + "."); continue; }
        const frammento = testo(sinistra.filter(p => (colonne!.codiceFine == null || p.x >= colonne!.codiceFine!) && !eUnita(p.text.trim()) && !/^Sommano\b/i.test(p.text)));
        const descr = [...corrente.descrizioni, frammento].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        let descrizione = descr || corrente.base || "Voce " + corrente.numero;
        descrizione = descrizione.replace(/^(?:Nr\.?\s*)?\d+\s+/i, "");
        if (corrente.codice && descrizione.startsWith(corrente.codice)) descrizione = descrizione.slice(corrente.codice.length).trim();
        const quantita = qs[0].n, prezzo = ps[0].n, importo = is[0].n;
        const incongruenza = Math.abs(Math.round(quantita * prezzo * 100) / 100 - importo) > 0.05;
        voci.push({ numero_ordine: corrente.numero, codici: corrente.codice ? [corrente.codice] : [],
          codice_tariffa: corrente.codice, descrizione, descrizione_troncata: /\.{3}|…/.test(descrizione),
          unita_misura: unita, quantita, prezzo_unitario: prezzo, importo, sezione: corrente.capitolo,
          is_sicurezza: sicurezza || /sicurezza|apprestamenti|protezion.*collettiv|misure preventive/i.test(corrente.capitolo ?? ""),
          is_detrazione: quantita < 0 || importo < 0, a_corpo: /corpo/i.test(unita),
          super_categoria: null, categoria: corrente.capitolo ? { numero: 0, nome: corrente.capitolo } : null, sotto_categoria: null,
          misure: [], pagina: corrente.pagina, avvisi: incongruenza ? ["Quantità × prezzo non coincide con l'importo stampato: valori originali conservati."] : [] });
        corrente.base ||= descrizione; corrente.descrizioni = [];
        continue;
      }
      if (corrente && sx && !/^(?:Riporto|A riportare|Pag\.|Pagina|COMPUTO|N\.R\.|Numero|DESCRIZIONE|U\.M\.|Lunghezza|Larghezza|Altezza|Parti|Uguali|par\.ug\.|lung\.|larg\.|H\/peso)/i.test(sx)
        && !/^Sommano\b/i.test(sx) && !cap && !(titolo && is.length === 1 && !qs.length && !ps.length) && pg.page >= corrente.pagina) {
        // Header and code cells must not enter the product description across a page break.
        if (!/DESCRIZIONE DEI LAVORI|DESCRIZIONE E COMPUTO|Elenco Prezzi/i.test(sx)
          && !sinistra.some(p => /^(?:codice|art\.|n\.)$/i.test(p.text.trim()))) {
          corrente.descrizioni.push(colonne.codiceFine == null ? sx : testo(sinistra.filter(p => p.x >= colonne!.codiceFine!)));
        }
      }
    }
  }
  if (voci.length < 2) return null;
  totale = perimetro.totaleAtteso ?? totale;
  diagnostica?.({ voci, totale });
  const somma = Math.round(voci.reduce((s, v) => s + (v.importo ?? 0), 0) * 100) / 100;
  if (totale == null || Math.abs(somma - totale) > 0.05) {
    // Una lettura parziale torna al percorso AI, senza presentarsi come completa.
    return null;
  }
  completaDescrizioniTariffarie(voci);
  if (perimetro.escluse) avvisi.push(perimetro.pagineSicurezza?.length
    ? `Perimetro: lette ${voci.filter(v => !v.is_sicurezza).length} voci principali e ${voci.filter(v => v.is_sicurezza).length} voci del computo sicurezza, con controllo dell'importo a base d'asta. ${perimetro.escluse} pagine di analisi prezzi allegate non sono sommate una seconda volta.`
    : `Perimetro: lette soltanto le ${voci.length} voci del computo principale. ${perimetro.escluse} pagine di analisi prezzi allegate restano nel PDF originale e non sono sommate una seconda volta. Gli oneri indicati soltanto nel riepilogo non sono trasformati in nuove voci.`);
  return completaFasiComputo({ formato: "tabellare_pdf", metadata: {}, voci, totale_dichiarato: totale, riepiloghi: [], prezzari: [],
    avvisi: [...avvisi, "Tabella letta sul dispositivo senza AI, con controllo del totale. Le misure di dettaglio restano nel PDF originale; non sono state inventate dimensioni o distinte."] });
}
