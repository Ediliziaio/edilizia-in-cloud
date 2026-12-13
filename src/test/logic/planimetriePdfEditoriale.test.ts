import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Buffer } from "node:buffer";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { misuraSuperficiFiniture, type FinituraZona } from "../../../shared/planimetrie/superficiFiniture";
import { controlloPrimaDellUso } from "../../../shared/planimetrie/verificaDocumento";
import { righeTestoPdf, schedaFinituraEditoriale, testataEditoriale, testoSuRighe } from "@/lib/planimetrie/pdfEditoriale";
import { esportaPresentazioneCliente } from "@/lib/planimetrie/presentazioneClientePdf";
import type { DatiFascicolo } from "@/lib/planimetrie/fascicoloPdf";

const mocks = vi.hoisted(() => ({ cattura: vi.fn(), png: vi.fn() }));
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: mocks.cattura }));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ pngDaSvg: mocks.png }));
const png = () => new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=", "base64"));
const foto = () => ({ arrayBuffer: async () => png().buffer });
beforeAll(() => vi.stubGlobal("Uint8Array", Object.getPrototypeOf(Buffer.prototype).constructor));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { mocks.cattura.mockReset().mockResolvedValue(foto()); mocks.png.mockReset().mockResolvedValue(foto()); });

async function leggi(bytes: Uint8Array) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  try {
    const pdf = await task.promise;
    const pagine = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n), contenuto = await p.getTextContent();
      const items = contenuto.items.filter(item => "str" in item).filter(item => item.str.trim());
      pagine.push({ testo: items.map(item => item.str).join(" "), items, w: p.view[2], h: p.view[3] });
    }
    return pagine;
  } finally { await task.destroy(); }
}
function margini(pagine: Awaited<ReturnType<typeof leggi>>, inferiore = 39) {
  for (const p of pagine) for (const item of p.items) {
    expect(item.transform[4], item.str).toBeGreaterThanOrEqual(39.5);
    expect(item.transform[4] + item.width, item.str).toBeLessThanOrEqual(p.w - 39);
    expect(item.transform[5], item.str).toBeGreaterThanOrEqual(inferiore);
    expect(item.transform[5] + item.height, item.str).toBeLessThanOrEqual(p.h - 20);
  }
}
function superficie(strati = 22): FinituraZona {
  return {
    id: "superficie", nome: "Finitura della zona giorno", tipo: "pavimento", origine: "rilevata", quotaCm: 0,
    poligono: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 300 }, { x: 0, y: 300 }],
    strati: Array.from({ length: strati }, (_, i) => ({ id: `strato-${i}`, nome: `Strato progressivo ${i + 1}`, materiale: "Materiale da scheda prodotto", funzione: "altro", origine: "rilevata", spessoreCm: 1 })),
    note: "NOTA INIZIALE " + "Confermare preparazione del supporto e condizioni di posa in cantiere. ".repeat(25) + "NOTA FINALE CONSERVATA",
  };
}
async function scheda(s: FinituraZona) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const misura = misuraSuperficiFiniture([s], { muri: [], aperture: [], locali: [] })[0];
  schedaFinituraEditoriale(doc, font, bold, s, misura, "Piano primo");
  return leggi(await doc.save());
}
function dati(): DatiFascicolo {
  const documento = structuredClone(bilocale) as unknown as Planimetria;
  documento.letturaDocumento = { protocolloVerifica: 1, avvisiIniziali: ["Confermare il verso della porta di ingresso."], superficiScritteMq: {}, verifiche: [{ id: "riscontro-cliente", tipo: "nota", descrizione: "Confermare la scelta dei materiali con il committente." }] };
  return { documento, titolo: "Casa del cliente", versione: 9, ambito: "fatto", profilo: "cliente", modalita: "preliminare", renders: [], avvisiIniziali: [], cartiglio: { azienda: { nome: "Studio di progetto" }, oggetto: "Presentazione", cliente: "Cliente di prova", indirizzoCantiere: "Via della Casa 6" } };
}

describe("PDF editoriali nativi", () => {
  it("manda a capo parole senza spazi e conserva tutto il testo nel PDF reale entro i margini", async () => {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const parola = "CodiceProdotto".repeat(24), testo = "Prima " + parola + " ultima parola";
    const righe = righeTestoPdf(testo, font, 11, 210);
    expect(righe.length).toBeGreaterThan(4);
    expect(righe.join("").replace(/\s/g, "")).toBe(testo.replace(/\s/g, ""));
    for (const r of righe) expect(font.widthOfTextAtSize(r, 11)).toBeLessThanOrEqual(210.01);
    const p = doc.addPage([841.89, 595.28]), y = testataEditoriale(p, font, bold, "Scheda di progetto");
    testoSuRighe(p, testo, 40, y, 210, font, 11);
    const pagine = await leggi(await doc.save());
    margini(pagine);
    expect(pagine[0].testo.replace(/\s/g, "")).toContain(parola);
    expect(pagine[0].testo).toContain("ultima parola");
  });

  it("mantiene tutti gli strati e la fine delle note su più pagine senza disegnare fuori foglio", async () => {
    const pagine = await scheda(superficie());
    expect(pagine.length).toBeGreaterThan(2);
    const testo = pagine.map(p => p.testo).join(" ");
    for (let n = 1; n <= 22; n++) expect(testo).toContain(`Strato progressivo ${n}`);
    expect(testo).toContain("NOTA INIZIALE");
    expect(testo).toContain("NOTA FINALE CONSERVATA");
    margini(pagine);
  });

  it("continua anche un singolo strato con nome e materiale lunghi oltre una pagina", async () => {
    const s = superficie(1);
    s.strati[0].nome = "Nome strato esteso ".repeat(95);
    s.strati[0].materiale = "Materiale da documentazione ".repeat(70) + "MARCATORE FINALE STRATO";
    const prima = JSON.stringify(s), pagine = await scheda(s);
    expect(JSON.stringify(s)).toBe(prima);
    const testoCompleto = pagine.map(p => p.testo).join(" ");
    expect(testoCompleto).toContain("MARCATORE FINALE STRATO");
    margini(pagine);
  });

  it("produce la presentazione con pianta e 3D, bozza e verifiche, senza sezioni economiche o modifiche ai dati", async () => {
    const d = dati(), prima = JSON.stringify(d);
    expect(controlloPrimaDellUso(d.documento, "pdf").ok).toBe(false);
    const risultato = await esportaPresentazioneCliente(d), pagine = await leggi(risultato.dati);
    const testo = pagine.map(p => p.testo).join(" ");
    expect(JSON.stringify(d)).toBe(prima);
    expect(risultato.vistePiano3D).toBeGreaterThan(0);
    expect(mocks.cattura).toHaveBeenCalled();
    expect(mocks.png).toHaveBeenCalled();
    for (const p of pagine) expect(p.testo).toContain("BOZZA PRELIMINARE");
    expect(testo).toContain("Scelte e verifiche del progetto");
    expect(testo).toContain("Confermare il verso della porta di ingresso.");
    expect(testo).toContain("Confermare la scelta dei materiali con il committente.");
    expect(testo).not.toMatch(/Computo metrico|Dimensionamento|Quadro economico|Capitolato|Registro dei riferimenti|Previsione dei costi|Fabbisogno/);
    margini(pagine.filter(p => p.testo.includes("PRESENTAZIONE CLIENTE")), 9);
    const pdf = await PDFDocument.load(risultato.dati);
    const indice = pdf.getPage(1).node.Annots();
    expect(indice?.size()).toBeGreaterThan(0);
  }, 20000);

  it("mantiene entro la copertina titoli e anagrafiche lunghi senza sovrapporli al piè di pagina", async () => {
    const d = dati();
    d.viste3DPreliminari = false;
    d.titolo = "Ristrutturazione completa dell'appartamento al secondo piano con terrazza e locali accessori";
    d.cartiglio.azienda.nome = "Studio associato di architettura, ingegneria e progettazione degli spazi abitativi";
    d.cartiglio.azienda.indirizzo = "Via del Centro Storico 125, edificio direzionale secondo piano, 10100 Torino, provincia di Torino";
    d.cartiglio.azienda.email = "amministrazione.progettazione@studioassociato.example";
    d.cartiglio.cliente = "Famiglia Rossi e Bianchi - progetto di riqualificazione dell'appartamento di proprietà";
    const risultato = await esportaPresentazioneCliente(d);
    const pagine = await leggi(risultato.dati);
    const copertina = pagine[0];
    expect(copertina.testo).toContain("locali accessori");
    const completo = pagine.map(p => p.testo).join(" ").replace(/\s/g, "");
    expect(completo).toContain("studioassociato.example");
    expect(completo).toContain(d.cartiglio.cliente!.replace(/\s/g, ""));
    for (const parola of d.cartiglio.azienda.indirizzo!.split(/\s+/)) expect(completo).toContain(parola);
    expect(pagine.map(p => p.testo).join(" ")).toContain("Studio preliminare");
    margini(pagine.filter(p => p.testo.includes("PRESENTAZIONE CLIENTE") || p.testo.includes("ANAGRAFICA")), 9);
    for (const item of copertina.items.filter(t => !t.str.includes("BOZZA") && t.transform[5] !== 16))
      expect(item.transform[5], item.str).toBeGreaterThan(39);
    expect(mocks.cattura).not.toHaveBeenCalled();
  }, 20000);

  it("bilancia venti rimandi su due indici da dieci righe, mantenendo destinazioni e footer", async () => {
    const d = dati();
    d.viste3DPreliminari = false;
    // Una distribuzione, tre ambienti, quindici viste archiviate e le verifiche.
    d.renderVisita = Array.from({ length: 15 }, (_, i) => ({
      id: `vista-${i}`, nome: `Render archivio ${String(i + 1).padStart(2, "0")}`, piano: "Piano terra",
      data: `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00Z`,
      anteprima: foto() as unknown as Blob, render: foto() as unknown as Blob, presentazioneCliente: "render" as const,
    }));
    const risultato = await esportaPresentazioneCliente(d), pagine = await leggi(risultato.dati);
    const pdf = await PDFDocument.load(risultato.dati), destinazioni: number[] = [];
    expect(risultato.pagine).toBe(23);
    for (const i of [1, 2]) {
      const p = pdf.getPage(i), annotazioni = p.node.Annots()!;
      expect(annotazioni.size()).toBe(10);
      expect(pagine[i].testo).toContain("BOZZA PRELIMINARE");
      expect(pagine[i].testo).toContain(`${i + 1} / ${risultato.pagine}`);
      let precedente = Infinity;
      for (let j = 0; j < annotazioni.size(); j++) {
        const link = pdf.context.lookup(annotazioni.get(j), PDFDict);
        const dest = link.lookup(PDFName.of("Dest"), PDFArray), rect = link.lookup(PDFName.of("Rect"), PDFArray);
        const target = pdf.getPages().findIndex(page => page.ref.toString() === dest.get(0).toString());
        expect(target).toBeGreaterThanOrEqual(3);
        destinazioni.push(target);
        const basso = rect.lookup(1, PDFNumber).asNumber(), alto = rect.lookup(3, PDFNumber).asNumber();
        expect(basso).toBeGreaterThan(39);
        expect(alto).toBeLessThan(precedente);
        precedente = basso;
        const numero = pagine[i].items.find(item => Math.abs(item.transform[4] - (841.89 - 40 - 22)) < .1 && Math.abs(item.transform[5] - (basso + 8)) < .1);
        expect(numero?.str).toBe(String(target + 1));
      }
    }
    expect(destinazioni).toHaveLength(20);
    expect(new Set(destinazioni).size).toBe(20);
    expect(destinazioni).toEqual([...destinazioni].sort((a, b) => a - b));
    expect(pagine[destinazioni.at(-1)!].testo).toContain("Scelte e verifiche del progetto");
    margini(pagine.slice(1, 3), 9);
  }, 20000);

  it("rifiuta il definitivo non verificato prima di generare immagini o modificare il documento", async () => {
    const d = dati(), prima = JSON.stringify(d);
    d.modalita = "definitivo";
    await expect(esportaPresentazioneCliente(d)).rejects.toThrow(/verifica la pianta/i);
    expect(mocks.cattura).not.toHaveBeenCalled();
    expect(mocks.png).not.toHaveBeenCalled();
    d.modalita = "preliminare";
    expect(JSON.stringify(d)).toBe(prima);
  });
});

it("raccoglie scelte e note per finitura nella sola variante, con campi riapribili",async()=>{
  const d=dati();
  const piano=d.documento.livelli[0];
  const proposta={...structuredClone(piano.fatto),id:"prova",nome:"Rovere"};
  proposta.locali.forEach(l=>{l.finiture={pavimento:"Rovere naturale",pareti:"Bianco",soffitto:"Avorio"};});
  piano.proposte=[proposta];
  d.ambito="progetto:prova";
  const {dati:bytes}=await esportaPresentazioneCliente(d);
  const pdf=await PDFDocument.load(bytes);
  const form=pdf.getForm();
  expect(form.getFields()).toHaveLength(proposta.locali.length*6);
  const nome="v9-finitura-1";
  expect(form.getDropdown(nome).getSelected()).toEqual(["Da decidere"]);
  form.getDropdown(nome).select("Chiedo modifica");
  form.getTextField(nome+"-note").setText("Preferisco il rovere chiaro.");
  const widgets=pdf.getPages().flatMap(p=>p.node.Annots()?.asArray().filter(a=>
    (pdf.context.lookup(a) as PDFDict).get(PDFName.of("Subtype"))?.toString()==="/Widget") ?? []);
  expect(widgets).toHaveLength(form.getFields().length);
  const esempio=await pdf.save();
  const riaperto=await PDFDocument.load(esempio);
  expect(riaperto.getForm().getDropdown(nome).getSelected()).toEqual(["Chiedo modifica"]);
  expect(riaperto.getForm().getTextField(nome+"-note").getText()).toBe("Preferisco il rovere chiaro.");
  const pagine=await leggi(bytes);
  const schede=pagine.filter(p=>p.testo.includes("Scelte delle finiture")&&p.testo.includes("PREFERENZA"));
  expect(schede.length).toBeGreaterThan(0);
  margini(schede,9);
});
