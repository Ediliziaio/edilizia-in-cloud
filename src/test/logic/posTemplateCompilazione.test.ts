import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { compilaModelloPos, leggiSegnapostiPos, preparaCampiModelloPos, validaModelloPos } from "@/lib/sicurezza/posTemplateCompilazione";
import { variabiliTemplatePos } from "@/lib/sicurezza/posTemplateVariabili";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";
import { posVuoto } from "../../../supabase/functions/_shared/posModello";
import type { DocumentoTemplate, DocumentoTemplateField } from "@/types/fea";

const companyId = "a1000000-0000-4000-a000-000000000001";
const id = "b1000000-0000-4000-a000-000000000001";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const template = (tipo: "pdf" | "docx" = "docx"): DocumentoTemplate => ({ id, company_id: companyId, tipo_doc: "pos", nome: "Modello del consulente", file_type: tipo, file_url: `${companyId}/${id}.${tipo}`, attivo: true, file_size: 100,
  descrizione: null, anteprima_url: null, created_by: null, created_at: "2026-12-02", updated_at: "2026-12-02" });
const campo = (nome: string, fonte_pos: string | null, extra: Partial<DocumentoTemplateField> = {}): DocumentoTemplateField => ({
  id: `campo-${nome}`, company_id: companyId, template_id: id, nome, fonte_pos, etichetta: nome, tipo: "testo", segnaposto: `{{${nome}}}`, opzioni_scelta: null, obbligatorio: true, valore_default: null, ordinamento: 0, created_at: "2026-12-02", ...extra,
});
async function docx(testo = "{{ragione}}", header = "", extra: Record<string, string> = {}) {
  const z = new JSZip();
  z.file("word/document.xml", `<w:document xmlns:w="${WORD}"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${testo}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`);
  z.file("word/styles.xml", "STILE-ORIGINALE");
  if (header) z.file("word/header1.xml", `<w:hdr xmlns:w="${WORD}"><w:p><w:r><w:t>${header}</w:t></w:r></w:p></w:hdr>`);
  Object.entries(extra).forEach(([p, v]) => z.file(p, v));
  return z.generateAsync({ type: "uint8array" });
}
const testoXml = (xml: string) => new DOMParser().parseFromString(xml, "application/xml").documentElement.textContent;
afterEach(() => vi.restoreAllMocks());

describe("variabili centralizzate del modello POS", () => {
  it("separa indirizzo del cantiere/committente e non espone firme, approvazioni o dati sanitari", () => {
    const dati = esempioPdfPos(); dati.contenuto.opera.cantiere.via = "CANTIERE"; dati.contenuto.opera.committente.indirizzo = "CLIENTE";
    const variabili = variabiliTemplatePos(dati);
    expect(variabili.find(v => v.id === "cantiere_indirizzo")?.valore).toContain("CANTIERE");
    expect(variabili.find(v => v.id === "committente_indirizzo")?.valore).toBe("CLIENTE");
    expect(variabili.find(v => v.id === "documento_stato")?.valore).toContain("NON APPROVATA");
    expect(variabili.find(v => v.id === "documento_revisione")?.valore).toBe("0");
    expect(variabili.every(v => !/firma|approvato_da|diagnosi/i.test(v.id))).toBe(true);
    expect(variabili.every(v => !!v.fonte)).toBe(true);
  });
  it("non inventa nominativi o riusa valori di default del modello", () => {
    const fields = [campo("datore", "azienda_datore_lavoro"), campo("manuale", null, { valore_default: "Datore del vecchio cantiere" })];
    const valori = preparaCampiModelloPos(fields, { contenuto: posVuoto(), revisione: 0, revisioni: [] });
    expect(valori.every(v => v.mancante)).toBe(true);
    expect(valori.map(v => v.valore).join(" ")).toContain("DA COMPLETARE");
    expect(valori.map(v => v.valore).join(" ")).not.toContain("vecchio cantiere");
  });
  it("ammette valori manuali espliciti e applica il formato data già esistente", () => {
    const dati = esempioPdfPos(); dati.contenuto.opera.data_inizio = "2026-12-02";
    expect(preparaCampiModelloPos([campo("inizio", "cantiere_data_inizio", { tipo: "data" }), campo("nota", null)], dati, { nota: "Dichiarazione verificata" }).map(v => v.valore)).toEqual(["02/12/2026", "Dichiarazione verificata"]);
  });
  it("rifiuta fonti libere, nomi duplicati e chiavi oggetto pericolose", () => {
    const dati = esempioPdfPos();
    expect(() => preparaCampiModelloPos([campo("nome", "qualsiasi.percorso")], dati)).toThrow("Variabile POS non riconosciuta");
    expect(() => preparaCampiModelloPos([campo("nome", null), campo("nome", null)], dati)).toThrow(/duplicati/);
    expect(() => preparaCampiModelloPos([campo("constructor", null)], dati)).toThrow(/non validi/);
  });
});

describe("DOCX del consulente: motore nativo e copia di lavoro", () => {
  it("trova segnaposti spezzati fra run e mantiene formato, header, XML escaping e righe senza AI", async () => {
    const bytes = await docx("{{ra</w:t></w:r><w:r><w:t>gione}} / {{lavorazioni}} / {{mancante}}", "{{ragione}}");
    expect(await leggiSegnapostiPos(bytes)).toEqual(["lavorazioni", "mancante", "ragione"]);
    const dati = esempioPdfPos(); dati.contenuto.impresa.ragione_sociale = "Edil & <Rossi>";
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("AI e rete bloccate"));
    const out = await compilaModelloPos({ template: template(), fields: [campo("ragione", "azienda_ragione_sociale"), campo("lavorazioni", "cantiere_lavorazioni"), campo("mancante", null)], bytes, companyId, dati });
    expect(fetch).not.toHaveBeenCalled();
    expect(out.nome).toBe("POS-TEST-POS-2026-modello-bozza.docx");
    expect(out.mancanti).toEqual(["mancante"]);
    const zip = await JSZip.loadAsync(out.bytes);
    expect(await zip.file("word/styles.xml")!.async("string")).toBe("STILE-ORIGINALE");
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("<w:b");
    expect(xml).toContain("<w:br");
    expect(testoXml(xml)).toContain("BOZZA DA VERIFICARE");
    expect(testoXml(xml)).toContain("[DA COMPLETARE: mancante]");
    expect(testoXml(xml)).toContain("Edil & <Rossi>");
    expect(testoXml(xml)).not.toContain("APPROVATORE SINTETICO");
    expect(testoXml(await zip.file("word/header1.xml")!.async("string"))).toContain("BOZZA POS");
    expect(new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror")).toHaveLength(0);
  });
  it("non lascia segnaposti non supportati o campi senza posizione nel documento", async () => {
    await expect(leggiSegnapostiPos(await docx("{{azienda.ragione_sociale}}"))).rejects.toThrow(/non supportato/);
    await expect(leggiSegnapostiPos(await docx("{{ragione}} e {{rotto"))).rejects.toThrow(/Segnaposto incompleto/);
    await expect(compilaModelloPos({ template: template(), fields: [campo("sbagliato", "azienda_ragione_sociale")], bytes: await docx(), companyId, dati: esempioPdfPos() })).rejects.toThrow(/Configura il campo/);
  });
  it("rifiuta macro, firme digitali e caricamenti attivi con risorse esterne", async () => {
    for (const [nome, contenuto] of [
      ["word/vbaProject.bin", "macro"], ["_xmlsignatures/sig1.xml", "firma"],
      ["word/_rels/document.xml.rels", '<Relationships><Relationship TargetMode="External" Type="image" Target="https://evil.invalid/x"/></Relationships>'],
    ]) await expect(validaModelloPos(await docx("{{ragione}}", "", { [nome]: contenuto }), "docx")).rejects.toThrow();
  });
  it("rifiuta tenant, categoria, campi e percorsi storage incoerenti prima di compilare", async () => {
    const base = { template: template(), fields: [campo("ragione", "azienda_ragione_sociale")], bytes: await docx(), companyId, dati: esempioPdfPos() };
    for (const modifiche of [{ companyId: "altra" }, { template: { ...base.template, tipo_doc: "contratto" as const } }, { template: { ...base.template, file_url: "altra/file.docx" } }, { fields: [campo("ragione", null, { company_id: "altra" })] }]) await expect(compilaModelloPos({ ...base, ...modifiche })).rejects.toThrow(/non appartenenti/);
  });
});

describe("PDF del consulente: mappatura visuale esistente", () => {
  it("compila la copia, conserva l’originale e rende esplicita la bozza nel PDF reale", async () => {
    const doc = await PDFDocument.create(); const p = doc.addPage(); const font = await doc.embedFont(StandardFonts.Helvetica);
    p.drawText("ORIGINALE MODELLO DEL CONSULENTE", { x: 30, y: 700, font, size: 12 });
    const form = doc.getForm().createTextField("spazio_originale"); form.addToPage(p, { x: 40, y: 590, width: 450, height: 40 });
    const bytes = await doc.save(); const prima = bytes.slice();
    const dati = esempioPdfPos(); dati.contenuto.impresa.ragione_sociale = "Edil Rossi SRL";
    const out = await compilaModelloPos({ template: template("pdf"), fields: [campo("ragione", "azienda_ragione_sociale", { posizioni_pdf: [{ pagina: 1, x: 0.1, y: 0.25, larghezza: 0.8, altezza: 0.15, font_size: 10 }] })], bytes, companyId, dati });
    expect(bytes).toEqual(prima);
    expect((await PDFDocument.load(bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(true);
    const statico = await PDFDocument.load(out.bytes);
    expect(statico.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(statico.getPages().every(pagina => !pagina.node.Annots()?.size())).toBe(true);
    expect(out.nome).toContain("modello-bozza.pdf");
    const task = getDocument({ data: out.bytes, useSystemFonts: true }); const letto = await task.promise;
    let testo = "";
    for (let i = 1; i <= letto.numPages; i++) testo += (await (await letto.getPage(i)).getTextContent()).items.map(v => "str" in v ? v.str : "").join(" ");
    expect(letto.numPages).toBe(2);
    expect(testo).toContain("Edil Rossi SRL");
    expect(testo).toContain("ORIGINALE MODELLO DEL CONSULENTE");
    expect(testo).toContain("NON APPROVATA");
    await task.destroy();
  });
  it("ferma un campo PDF senza posizione invece di scaricare un valore invisibile", async () => {
    const doc = await PDFDocument.create(); doc.addPage();
    await expect(compilaModelloPos({ template: template("pdf"), fields: [campo("ragione", "azienda_ragione_sociale")], bytes: await doc.save(), companyId, dati: esempioPdfPos() })).rejects.toThrow("Posiziona prima il campo");
  });
});
