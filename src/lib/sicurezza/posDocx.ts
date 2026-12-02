import { zipSync, strToU8 } from "fflate";
import { parse } from "parse5";
import { costruisciHtmlPos, type DatiStampaPos } from "../../../supabase/functions/_shared/posHtml";

export const MIME_DOCX_POS = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export type BozzaWordPos = Pick<DatiStampaPos, "contenuto" | "revisione" | "revisioni" | "codiceCommessa">;

interface Nodo {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Nodo[];
}
const figli = (n: Nodo) => n.childNodes ?? [];
const attr = (n: Nodo, nome: string) => n.attrs?.find(a => a.name === nome)?.value ?? "";
const classe = (n: Nodo, nome: string) => attr(n, "class").split(/\s+/).includes(nome);
const xml = (s: string) => s
  // XML 1.0 non ammette i caratteri di controllo, anche se il browser li accetta.
  .replace(/[\p{Cc}\ufffe\uffff]/gu, c => c === "\n" || c === "\r" || c === "\t" ? c : "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const ignorato = (n: Nodo) => ["svg", "script", "style", "img"].includes(n.tagName ?? "");
function trova(n: Nodo, prova: (n: Nodo) => boolean): Nodo | undefined {
  if (prova(n)) return n;
  for (const f of figli(n)) { const trovato = trova(f, prova); if (trovato) return trovato; }
}
function testo(n: Nodo): string {
  if (ignorato(n)) return "";
  if (n.nodeName === "#text") return (n.value ?? "").replace(/[\t\r\n ]+/g, " ");
  if (n.tagName === "br") return "\n";
  return figli(n).map(testo).join("") + (["p", "li", "div"].includes(n.tagName ?? "") ? "\n" : "");
}
const NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const PROLOGO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const LARGHEZZA = 9638; // A4, margini laterali 2 cm, in ventesimi di punto.
function paragrafo(t: string, stile = "Normal", proprieta = ""): string {
  const righe = t.trim().split("\n");
  const runs = righe.map((r, i) => `${i ? "<w:r><w:br/></w:r>" : ""}<w:r><w:t xml:space="preserve">${xml(r)}</w:t></w:r>`).join("");
  return `<w:p><w:pPr><w:pStyle w:val="${stile}"/>${proprieta}</w:pPr>${runs}</w:p>`;
}
function righeTabella(n: Nodo): Nodo[] {
  return figli(n).flatMap(f => f.tagName === "tr" ? [f] : ["thead", "tbody", "tfoot"].includes(f.tagName ?? "") ? righeTabella(f) : []);
}
function tabella(n: Nodo): string {
  const righe = righeTabella(n);
  const celle = (r: Nodo) => figli(r).filter(c => c.tagName === "td" || c.tagName === "th");
  const span = (c: Nodo) => Math.min(20, Math.max(1, Number(attr(c, "colspan")) || 1));
  const colonne = Math.max(1, ...righe.map(r => celle(r).reduce((somma, c) => somma + span(c), 0)));
  const proporzioni = classe(n, "lavorazione") && colonne === 3 ? [5, 25, 70]
    : classe(n, "matrice") && colonne === 8 ? [5, 19, 14, 8, 10.5, 10.5, 9, 24]
    : colonne === 2 && righe.some(r => celle(r).some(c => classe(c, "et"))) ? [28, 72]
    : Array(colonne).fill(100 / colonne) as number[];
  // La descrizione deve avere spazio anche nelle righe con etichetta su due colonne.
  const larghezze = proporzioni.map(p => Math.floor(LARGHEZZA * p / 100));
  larghezze[larghezze.length - 1] += LARGHEZZA - larghezze.reduce((a, b) => a + b, 0);
  const body = righe.map(r => {
    let colonna = 0;
    const header = celle(r).every(c => c.tagName === "th");
    return `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${celle(r).map(c => {
      const nSpan = span(c);
      const width = larghezze.slice(colonna, colonna + nSpan).reduce((a, b) => a + b, 0);
      colonna += nSpan;
      const props = `<w:tcW w:w="${width}" w:type="dxa"/>${nSpan > 1 ? `<w:gridSpan w:val="${nSpan}"/>` : ""}${c.tagName === "th" ? '<w:shd w:val="clear" w:fill="E8EEF5"/>' : ""}`;
      const blocchi = figli(c).some(f => ["table", "ul", "ol", "p"].includes(f.tagName ?? ""))
        ? figli(c).map(blocco).join("") : paragrafo(testo(c), c.tagName === "th" ? "TableHeading" : "TableText");
      // Ogni cella termina con un paragrafo, anche dopo una tabella annidata.
      return `<w:tc><w:tcPr>${props}</w:tcPr>${blocchi}${blocchi.endsWith("</w:p>") ? "" : paragrafo("", "TableText")}</w:tc>`;
    }).join("")}</w:tr>`;
  }).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${LARGHEZZA}" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(l => `<w:${l} w:val="single" w:sz="4" w:color="C3CBD6"/>`).join("")}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="65" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="65" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${larghezze.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${body}</w:tbl>`;
}
function blocco(n: Nodo): string {
  if (ignorato(n)) return "";
  if (n.tagName === "table") return tabella(n);
  if (n.tagName === "ul" || n.tagName === "ol") return figli(n).filter(f => f.tagName === "li")
    .map(f => paragrafo(testo(f), "Normal", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')).join("");
  const h = n.tagName?.match(/^h([1-6])$/);
  if (h) return paragrafo(testo(n), Number(h[1]) === 1 ? "Title" : `Heading${Math.min(3, Number(h[1]) - 1)}`);
  if (n.tagName === "p") return paragrafo(testo(n), classe(n, "nota") ? "Note" : "Normal");
  if (n.nodeName === "#text") return testo(n).trim() ? paragrafo(testo(n)) : "";
  return figli(n).map(blocco).join("");
}

/**
 * Esporta solo una copia di lavoro: stesso HTML semantico del PDF, tabelle Word native,
 * nessun server, allegato remoto, macro, firma, approvazione o codice di verifica.
 * Gli originali degli allegati restano nel fascicolo; qui se ne include l'elenco.
 */
export function generaDocxBozzaPos(dati: BozzaWordPos): Uint8Array {
  const avviso = "COPIA WORD MODIFICABILE — BOZZA DA VERIFICARE. Le modifiche in Word non aggiornano il gestionale. Allegati originali esclusi; consultare il fascicolo. Non è un’emissione approvata né firmata.";
  const html = costruisciHtmlPos({ contenuto: dati.contenuto, revisione: dati.revisione,
    revisioni: dati.revisioni, codiceCommessa: dati.codiceCommessa, stato: "bozza", avvisoCopia: avviso });
  const root = parse(html) as unknown as Nodo;
  const pagina = trova(root, n => classe(n, "pagina"));
  if (!pagina) throw new Error("Modello POS non riconosciuto.");
  // Le avvertenze rimangono in apertura, ma le loro voci sono veri paragrafi/elenco Word.
  const corpo = figli(pagina).map(n => classe(n, "bozza")
    ? paragrafo("BOZZA — non vale come POS approvato.", "Warning") + figli(n).filter(f => f.tagName === "ul").map(blocco).join("")
    : blocco(n)).join("");
  const testata = [dati.contenuto.impresa.ragione_sociale, dati.codiceCommessa].filter(Boolean).join(" · ");
  const files: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[["document", "document.main"], ["styles", "styles"], ["numbering", "numbering"], ["settings", "settings"], ["header1", "header"], ["footer1", "footer"]].map(([n, type]) => `<Override PartName="/word/${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<Relationships xmlns="${REL}">${["styles", "numbering", "settings", "header", "footer"].map((n, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${n}" Target="${n === "header" || n === "footer" ? `${n}1` : n}.xml"/>`).join("")}</Relationships>`,
    "word/document.xml": `<w:document xmlns:w="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${corpo}<w:sectPr><w:headerReference w:type="default" r:id="rId4"/><w:footerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567"/></w:sectPr></w:body></w:document>`,
    "word/header1.xml": `<w:hdr xmlns:w="${NS}">${paragrafo(testata, "Note")}</w:hdr>`,
    "word/footer1.xml": `<w:ftr xmlns:w="${NS}">${paragrafo("BOZZA MODIFICABILE · Rev. " + dati.revisione, "Note")}<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">Pagina </w:t></w:r><w:fldSimple w:instr="PAGE"/></w:p></w:ftr>`,
    "word/settings.xml": `<w:settings xmlns:w="${NS}"><w:updateFields w:val="true"/><w:defaultTabStop w:val="720"/></w:settings>`,
    "word/numbering.xml": `<w:numbering xmlns:w="${NS}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="360"/></w:tabs><w:ind w:left="360" w:hanging="180"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    "word/styles.xml": stili(),
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([nome, s]) => [nome, strToU8(PROLOGO + s)])), { level: 6 });
}
function stili(): string {
  const stile = (id: string, size: number, extra = "", p = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80" w:after="100"/>${p}</w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="${size}"/>${extra}</w:rPr></w:style>`;
  return `<w:styles xmlns:w="${NS}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/><w:lang w:val="it-IT"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="100" w:line="260" w:lineRule="auto"/></w:pPr></w:style>${stile("Title", 36, '<w:b/><w:color w:val="183451"/>', "<w:keepNext/>")}${[1, 2, 3].map((n) => stile(`Heading${n}`, 28 - n * 2, '<w:b/><w:color w:val="183451"/>', `<w:keepNext/><w:outlineLvl w:val="${n - 1}"/>`)).join("")}${stile("Warning", 22, '<w:b/><w:color w:val="B91C1C"/>')}${stile("Note", 16, '<w:color w:val="526174"/>')}${stile("TableText", 17)}${stile("TableHeading", 17, "<w:b/>")}</w:styles>`;
}

export function nomeDocxBozzaPos(codice?: string | null): string {
  const sicuro = (codice || "cantiere").replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 100);
  return `POS-${sicuro || "cantiere"}-bozza.docx`;
}
