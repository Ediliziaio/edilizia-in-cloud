import JSZip from "jszip";
import { PDFDocument, PDFDict, PDFName, PDFSignature, StandardFonts, rgb, degrees } from "pdf-lib";
import { compilaDocxTemplate } from "@/lib/documenti/templateDocx";
import { compilaPdfTemplate, erroriValoriCampi, valoreCampo } from "@/lib/documenti/templateCompilazione";
import type { DocumentoTemplate, DocumentoTemplateField } from "@/types/fea";
import type { BozzaWordPos } from "./posDocx";
import { variabiliTemplatePos } from "./posTemplateVariabili";

export const AVVISO_MODELLO_POS = "BOZZA DA VERIFICARE - NON APPROVATA NE FIRMATA. La compilazione del modello non verifica i contenuti minimi del POS. Allegati originali esclusi. Le modifiche esterne non aggiornano il gestionale.";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NOMI = /^[a-z][a-z0-9_]*$/;
const nomeValido = (n: string) => NOMI.test(n) && !["constructor", "prototype", "__proto__"].includes(n);
const partiWord = (zip: JSZip) => Object.keys(zip.files).filter(p => /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes)\.xml$/.test(p));
function xmlWord(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Il modello Word non è leggibile.");
  return doc;
}
async function zipSicuro(bytes: Uint8Array): Promise<JSZip> {
  const zip = await JSZip.loadAsync(bytes);
  if (!zip.file("word/document.xml")) throw new Error("Il modello non è un DOCX valido.");
  if (Object.keys(zip.files).some(p => /(?:_xmlsignatures|vbaproject|activex|embeddings)/i.test(p))) {
    throw new Error("Carica un modello DOCX senza firme digitali, macro o oggetti incorporati.");
  }
  let totale = 0;
  for (const [nome, entry] of Object.entries(zip.files)) {
    const dimensione = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    totale += dimensione;
    if (dimensione > 12 * 1024 * 1024 || totale > 30 * 1024 * 1024) throw new Error("Il contenuto del modello DOCX è troppo grande.");
    if (nome.endsWith(".rels")) {
      const doc = xmlWord(await entry.async("string"));
      if (Array.from(doc.getElementsByTagName("Relationship")).some(r => r.getAttribute("TargetMode") === "External" && !r.getAttribute("Type")?.endsWith("/hyperlink"))) {
        throw new Error("Il modello contiene collegamenti automatici a file esterni: incorpora le risorse nel DOCX.");
      }
    }
  }
  return zip;
}

/** Detect native {{field_name}} placeholders across Word runs, headers and footers. */
export async function leggiSegnapostiPos(bytes: Uint8Array): Promise<string[]> {
  const zip = await zipSicuro(bytes);
  const nomi = new Set<string>();
  for (const path of partiWord(zip)) {
    const doc = xmlWord(await zip.file(path)!.async("string"));
    for (const p of Array.from(doc.getElementsByTagNameNS(WORD, "p"))) {
      const testo = Array.from(p.getElementsByTagNameNS(WORD, "t")).map(n => n.textContent ?? "").join("");
      if (/\{\{|\}\}/.test(testo.replace(/\{\{[^{}]+\}\}/g, ""))) throw new Error("Segnaposto incompleto nel modello Word: controlla le parentesi.");
      for (const m of testo.matchAll(/\{\{([^{}]+)\}\}/g)) {
        if (!nomeValido(m[1])) throw new Error(`Segnaposto «${m[1]}» non supportato: usa soltanto lettere minuscole, numeri e trattini bassi.`);
        nomi.add(m[1]);
      }
    }
  }
  if (!nomi.size) throw new Error("Inserisci almeno un segnaposto {{nome_campo}} nel modello Word.");
  return [...nomi].sort();
}

export async function validaModelloPos(bytes: Uint8Array, tipo: "pdf" | "docx"): Promise<void> {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error("Carica un modello non vuoto, fino a 10 MB.");
  if (tipo === "docx") { await leggiSegnapostiPos(bytes); return; }
  const pdf = await PDFDocument.load(bytes);
  if (!pdf.getPageCount()) throw new Error("Il modello PDF non contiene pagine.");
  if (pdf.getForm().getFields().some(f => f instanceof PDFSignature)) throw new Error("Carica un PDF senza firme o campi di firma digitale; la copia POS resta una bozza.");
}

export interface CampoCompilatoPos { campo: DocumentoTemplateField; valore: string; fonte: string; mancante: boolean }
/** No fallback to a previous site's defaults. Only explicit input or current POS sources. */
export function preparaCampiModelloPos(fields: DocumentoTemplateField[], dati: BozzaWordPos, manuali: Record<string, string> = {}): CampoCompilatoPos[] {
  const variabili = new Map(variabiliTemplatePos(dati).map(v => [v.id, v]));
  const usati = new Set<string>();
  return fields.map(campo => {
    if (!nomeValido(campo.nome) || usati.has(campo.nome)) throw new Error("Il modello contiene nomi di campo duplicati o non validi.");
    usati.add(campo.nome);
    const fonte = campo.fonte_pos ? variabili.get(campo.fonte_pos) : undefined;
    if (campo.fonte_pos && !fonte) throw new Error(`Variabile POS non riconosciuta per «${campo.etichetta}».`);
    const valore = fonte ? fonte.valore : Object.hasOwn(manuali, campo.nome) ? manuali[campo.nome].trim() : "";
    const pulito: DocumentoTemplateField = { ...campo, valore_default: null };
    if (valore) {
      const errori = erroriValoriCampi([pulito], { [campo.nome]: valore });
      if (errori.length) throw new Error(errori.join("\n"));
    }
    return { campo, valore: valore ? valoreCampo(pulito, { [campo.nome]: valore }) : `[DA COMPLETARE: ${campo.etichetta}]`,
      fonte: fonte ? `POS · ${fonte.fonte}` : "Inserimento manuale per questa copia", mancante: !valore };
  });
}

function paragrafo(doc: Document, testo: string): Element {
  const p = doc.createElementNS(WORD, "w:p");
  const r = doc.createElementNS(WORD, "w:r");
  const t = doc.createElementNS(WORD, "w:t");
  t.setAttribute("xml:space", "preserve"); t.textContent = testo; r.append(t); p.append(r); return p;
}
async function marcaWord(bytes: Uint8Array, modello: string, mancanti: string[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  for (const path of partiWord(zip)) {
    const doc = xmlWord(await zip.file(path)!.async("string"));
    // Native compiler preserves runs and XML escaping. Add real Word line breaks
    // for multiline POS values without replacing its formatting/template engine.
    for (const t of Array.from(doc.getElementsByTagNameNS(WORD, "t"))) {
      const righe = (t.textContent ?? "").split(/\r?\n/);
      if (righe.length === 1) continue;
      t.textContent = righe[0];
      let precedente: Node = t;
      for (const riga of righe.slice(1)) {
        const br = doc.createElementNS(WORD, "w:br");
        const testo = doc.createElementNS(WORD, "w:t"); testo.setAttribute("xml:space", "preserve"); testo.textContent = riga;
        precedente.parentNode!.insertBefore(br, precedente.nextSibling);
        br.parentNode!.insertBefore(testo, br.nextSibling); precedente = testo;
      }
    }
    if (path === "word/document.xml") {
      const body = doc.getElementsByTagNameNS(WORD, "body")[0];
      body.insertBefore(paragrafo(doc, AVVISO_MODELLO_POS), body.firstChild);
      const riepilogo = paragrafo(doc, `Modello: ${modello}. ${mancanti.length ? `Campi da completare: ${mancanti.join("; ")}.` : "I campi del modello sono compilati; resta la verifica del POS e del cantiere."}`);
      body.insertBefore(riepilogo, body.childNodes[1] ?? null);
    } else if (/^word\/(?:header|footer)/.test(path)) doc.documentElement.insertBefore(paragrafo(doc, "BOZZA POS - NON APPROVATA NE FIRMATA"), doc.documentElement.firstChild);
    zip.file(path, new XMLSerializer().serializeToString(doc));
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

async function marcaPdf(bytes: Uint8Array, modello: string, mancanti: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pagineOriginali = [...doc.getPages()];
  for (const p of pagineOriginali) {
    const { width, height } = p.getSize();
    p.drawText("BOZZA POS - NON APPROVATA NE FIRMATA", { x: 25, y: Math.min(20, height / 10), font, size: 8, color: rgb(0.7, 0.1, 0.1) });
    p.drawText("BOZZA", { x: width / 4, y: height / 2, size: Math.min(52, width / 8), font, rotate: degrees(30), opacity: 0.12, color: rgb(0.7, 0.1, 0.1) });
  }
  let pagina = doc.insertPage(0, [595.28, 841.89]);
  let y = 790;
  const scrivi = (testo: string, grande = false) => {
    const size = grande ? 16 : 10;
    let riga = "";
    const stampa = () => {
      if (y < 55) { pagina = doc.addPage([595.28, 841.89]); y = 790; }
      pagina.drawText(riga, { x: 40, y, font, size, color: rgb(0.2, 0.2, 0.2) }); y -= size * 1.5;
    };
    for (const parola of testo.split(/\s+/)) {
      const proposta = riga ? `${riga} ${parola}` : parola;
      if (font.widthOfTextAtSize(proposta, size) > 510 && riga) { stampa(); riga = parola; } else riga = proposta;
    }
    if (riga) stampa(); y -= 5;
  };
  scrivi("BOZZA POS DA VERIFICARE", true); scrivi(AVVISO_MODELLO_POS);
  scrivi(`Modello: ${modello}`);
  scrivi(mancanti.length ? "Campi del modello da completare:" : "Campi compilati: resta necessaria la verifica del POS e delle condizioni effettive di cantiere.");
  mancanti.forEach(m => scrivi(`- ${m}`));
  return doc.save();
}

async function pdfStaticoPrimaDeiValori(bytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes);
  // Use the existing visual coordinates on a static copy. Live form widgets
  // must not paint an empty appearance over the values just overlaid.
  const form = pdf.getForm();
  form.flatten();
  // Some producers leave orphaned widget annotations after flattening. Remove
  // only widgets from this static copy, preserving links and other annotations.
  for (const pagina of pdf.getPages()) {
    const annotazioni = pagina.node.Annots();
    if (!annotazioni) continue;
    for (let i = annotazioni.size() - 1; i >= 0; i--) {
      const annotazione = pdf.context.lookup(annotazioni.get(i));
      if (!annotazione || annotazione instanceof PDFDict && annotazione.lookup(PDFName.of("Subtype"))?.toString() === "/Widget") annotazioni.remove(i);
    }
    if (!annotazioni.size()) pagina.node.delete(PDFName.of("Annots"));
  }
  if (!form.getFields().length) pdf.catalog.delete(PDFName.of("AcroForm"));
  return pdf.save();
}

export async function compilaModelloPos(input: {
  template: DocumentoTemplate; fields: DocumentoTemplateField[]; bytes: Uint8Array;
  companyId: string; dati: BozzaWordPos; manuali?: Record<string, string>;
}): Promise<{ bytes: Uint8Array; mime: string; nome: string; mancanti: string[] }> {
  const { template, fields, companyId } = input;
  if (template.company_id !== companyId || template.tipo_doc !== "pos" || !template.attivo || !template.file_url.startsWith(`${companyId}/`) || fields.some(f => f.company_id !== companyId || f.template_id !== template.id)) throw new Error("Modello o campi non appartenenti all’azienda e al POS selezionati.");
  if (!fields.length) throw new Error("Configura almeno un campo prima di compilare il modello.");
  await validaModelloPos(input.bytes, template.file_type);
  const campi = preparaCampiModelloPos(fields, input.dati, input.manuali);
  const mancanti = campi.filter(c => c.mancante).map(c => c.campo.etichetta);
  const valori = Object.fromEntries(campi.map(c => [c.campo.nome, c.valore]));
  const semplici = fields.map<DocumentoTemplateField>(f => ({ ...f, tipo: "testo" as const, obbligatorio: false, valore_default: null }));
  const file = template.file_type === "docx"
    ? await marcaWord(await compilaDocxTemplate(input.bytes, semplici, valori), template.nome, mancanti)
    : await marcaPdf(await compilaPdfTemplate(await pdfStaticoPrimaDeiValori(input.bytes), semplici, valori), template.nome, mancanti);
  const sicuro = (input.dati.codiceCommessa || "cantiere").replace(/[^\p{L}\p{N}_-]+/gu, "-").slice(0, 90);
  return { bytes: file, mancanti, mime: template.file_type === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    nome: `POS-${sicuro}-modello-bozza.${template.file_type}` };
}
