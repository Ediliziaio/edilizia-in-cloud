import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import { inflateSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { bagnoDaVerificare, bagnoVerificatoSintetico } from "../fixtures/bagnoDaVerificare";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFPage, PDFRawStream, PDFString } from "pdf-lib";
import type { RichiestaVistaProgetto } from "@/components/planimetrie/tred/fotogramma";

const immagini = vi.hoisted(() => ({ catture: 0, schemi: [] as string[], viste: [] as RichiestaVistaProgetto[] }));
// L'impaginazione PDF e i disegni vettoriali sono reali. Solo WebGL e raster SVG
// sono sostituiti: queste immagini non sono render AI del documento dell'utente.
const pixel = () => new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4d0AAAAASUVORK5CYII=", "base64"));
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({
  catturaVistaProgetto: async (r: RichiestaVistaProgetto) => { immagini.catture++; immagini.viste.push(r); return new NodeBlob([pixel()], { type: "image/png" }); },
}));
vi.mock("@/lib/planimetrie/render/renderDallaPianta", () => ({ pngDaSvg: async (svg: string) => {
  immagini.schemi.push(svg);
  return new NodeBlob([pixel()], { type: "image/png" });
} }));
import { esportaFascicolo, type DatiFascicolo } from "@/lib/planimetrie/fascicoloPdf";
import {salvaCalcoliCasa} from "@/lib/planimetrie/dimensionamentoCasa";
import { contaAperture } from "@/lib/planimetrie/abachi";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
const dati = (): Omit<DatiFascicolo, "documento"> => ({ titolo: "Verifica software - dati sintetici", versione: 1, ambito: "fatto", renders: [], cartiglio: { azienda: { nome: "Verifica locale" }, data: new Date("2026-11-10T12:00:00Z") } });
afterEach(() => {
  immagini.schemi.length = 0;
  immagini.viste.length = 0;
  vi.unstubAllGlobals();
});

it.each(["disimpegno", "corridoio", "lavanderia", "ripostiglio"])("l'anteprima del %s mostra lo spaccato aperto senza collocare la camera contro la parete", async destinazione => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const stato = documento.livelli[0].fatto;
  const locale = stato.locali[0];
  locale.destinazione = destinazione as typeof locale.destinazione;
  locale.nome = "Vano tecnico";
  locale.contorno = [{ x: 0, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 100 }, { x: 0, y: 100 }];
  stato.muri = locale.contorno.map((p1, i) => ({ id: "m-" + i, p1, p2: locale.contorno[(i + 1) % 4],
    spessore: 10, altezza: 270, tipo: "tramezzo", stato: "esistente", origine: "rilevata" }));
  stato.aperture = [];
  stato.elementi = [{ ...stato.elementi[0], id: "vmc", tipo: "vmc", localeId: locale.id,
    posizione: { x: 55, y: 50 }, larghezza: 60, profondita: 45, altezza: 245, rotazione: 0 }];
  const originale = structuredClone(documento);
  await esportaFascicolo({ ...dati(), documento });
  const richiesta = immagini.viste.find(v => v.soffitto === false && v.pianta.locali.length === 1
    && v.pianta.locali[0].id === locale.id && v.scena?.mesh.some(m => m.riferimento === "vmc"));
  expect(richiesta).toBeDefined();
  const { scena, telecamera } = richiesta!;
  // Camera esterna, sopra il vano; nessuna superficie di soffitto chiude la vista.
  expect(telecamera.posizione[1]).toBeGreaterThan(2.7);
  expect(scena?.mesh.some(m => m.genere === "soffitto")).toBe(false);
  const muri = scena!.mesh.filter(m => m.genere === "muro");
  expect(muri.some(m => Math.max(...m.posizioni.filter((_, i) => i % 3 === 1)) < 1)).toBe(true);
  expect(scena?.mesh.some(m => m.riferimento === "vmc")).toBe(true);
  expect(documento).toEqual(originale);
});

it.each([undefined, "sagoma_tavola"])("la scheda del box usa la grafica selezionata (%s) per entrambe le auto e le inquadra a tetto aperto", async modelloAuto => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const stato = documento.livelli[0].fatto;
  const locale = stato.locali[0];
  locale.nome = "Box";
  const modello = stato.elementi[0];
  stato.elementi = [100, 300].map((y, i) => ({ ...modello, tipo: "auto", modello: modelloAuto, id: "auto-" + i, localeId: locale.id,
    posizione: { x: 95, y }, larghezza: 60, profondita: 110, trattiSimbolo: [[{ x: .2, y: .3 }, { x: -.2, y: -.4 }]],
  }));
  await esportaFascicolo({ ...dati(), documento });
  const schema = immagini.schemi.find(svg => svg.includes("Box"));
  if (modelloAuto) expect(schema?.match(/<polyline /g)).toHaveLength(2);
  else expect(schema?.match(/<polygon /g)?.length).toBeGreaterThan(10);
  const garage = immagini.viste.find(v => v.soffitto === false && v.pianta.locali[0]?.nome === "Box" && !v.pianta.muri.length);
  expect(garage?.pianta.elementi.map(e => e.id)).toEqual(["auto-0", "auto-1"]);
});

it("distingue le misure della scheda Fiat da quelle modificate in abaco e nella scheda del box", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const stato = documento.livelli[0].fatto;
  stato.locali[0].nome = "Box";
  stato.elementi = [190, 180].map((larghezza, i) => ({
    ...stato.elementi[0], id: "auto-" + i, tipo: "auto", modello: "fiat_500e", fonteIngombro: "catalogo",
    posizione: { x: 95, y: i * 150 }, larghezza, profondita: 363.2, altezza: 152.7, localeId: stato.locali[0].id,
  }));
  const pdf = await PDFDocument.load((await esportaFascicolo({ ...dati(), documento })).dati);
  const righe = pdf.getPages().map(p => p.node.lookup(PDFName.of("Contents"), PDFArray).asArray()
    .map(ref => inflateSync((pdf.context.lookup(ref) as PDFRawStream).getContents()).toString("latin1")).join("\n"))
    .map(s => Array.from(s.matchAll(/<([a-f0-9]+)> Tj/gi), m => Buffer.from(m[1], "hex").toString("latin1")).join(" "));
  const abaco = righe.find(s => s.includes("ELEMENTO E MODELLO"));
  expect(abaco).toContain("Come da scheda tecnica");
  expect(abaco).toContain("Misure personalizzate");
  const ambiente = righe.find(s => s.includes("Pianta arredata") && s.includes("Fiat"));
  expect(ambiente).toContain("190 × 363,2 cm (come da scheda tecnica)");
  expect(ambiente).toContain("180 × 363,2 cm (misure personalizzate)");
  const annotazioni = pdf.getPage(righe.indexOf(abaco!)).node.lookup(PDFName.of("Annots"), PDFArray);
  const uri = annotazioni.asArray().flatMap(ref => {
    const azione = pdf.context.lookup(ref, PDFDict).lookupMaybe(PDFName.of("A"), PDFDict);
    return azione ? [azione.lookup(PDFName.of("URI"), PDFString).decodeText()] : [];
  });
  expect(uri).toContain("https://www.fiat.it/modello/fiat-500-elettrica/dettagli-tecnici");
});

it("allega il riferimento del ricalco manuale e il rimando all’indice anche senza una lettura automatica", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  delete documento.letturaDocumento;
  const sorgente = vi.fn(async () => pixel());
  const senza = await esportaFascicolo({ ...dati(), documento });
  const con = await esportaFascicolo({ ...dati(), documento,
    originaleDiRiferimento: { nome: "Rilievo del garage" }, leggiDocumentoOriginale: sorgente,
  });
  expect(sorgente).toHaveBeenCalledOnce();
  expect(con.pagine).toBe(senza.pagine + 1);
  expect(con.avvisi).toBe(0);
  const pdf = await PDFDocument.load(con.dati);
  const indice = pdf.getPage(1);
  for (const pagina of [pdf.getPage(0), ...pdf.getPages().slice(2)]) {
    const link = pagina.node.lookup(PDFName.of("Annots"), PDFArray).asArray().map(ref => pdf.context.lookup(ref, PDFDict));
    expect(link.some(a => a.lookup(PDFName.of("Dest"), PDFArray).get(0) === indice.ref)).toBe(true);
  }
});

it("un documento non verificato blocca il PDF prima di creare viste o leggere immagini", async () => {
  immagini.catture = 0;
  await expect(esportaFascicolo({ ...dati(), documento: bagnoDaVerificare() })).rejects.toThrow(/Prima di PDF/);
  expect(immagini.catture).toBe(0);
});

it("il fascicolo verificato conserva originale, quote alternative e conferme con pagine e indice validi", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoVerificatoSintetico();
  documento.letturaDocumento!.sorgente = { percorso: "azienda/ricalco/esempio.png", nome: "Documento sintetico per test", foglio: { x: .25, y: 0, larghezza: .5, altezza: 1 } };
  // Pagina verticale da 30 × 60 px, con margini laterali aggiunti per il riconoscimento.
  const originaleConMargini = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAADwAAAA8CAAAAAAfl4auAAAAKUlEQVR4nO3LsQEAAATAMF87n5nBA9K5iZrl2ZoDhmEYhmEYhmEY/ogbhBpGR2rmPvQAAAAASUVORK5CYII=", "base64"));
  const immagine = () => new NodeBlob([pixel()], { type: "image/png" }) as Blob;
  const esito = await esportaFascicolo({
    ...dati(), documento, leggiDocumentoOriginale: async () => originaleConMargini,
    renderVisita: [{ id: "ingresso", nome: "Ingresso", piano: "Piano terra", data: "2026-11-10", anteprima: immagine(), render: immagine() }],
  });
  const letto = await PDFDocument.load(esito.dati);
  expect(letto.getPageCount()).toBe(esito.pagine);
  expect(esito.pagine).toBeGreaterThan(8);
  const allegatoVerticale = letto.getPages().find(p => p.getHeight() > p.getWidth() && p.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)?.keys().length);
  expect(allegatoVerticale?.getWidth()).toBeCloseTo(595.28);
  expect(allegatoVerticale?.getHeight()).toBeCloseTo(841.89);
  expect(letto.getTitle()).toContain("dati sintetici");
  expect(esito).toMatchObject({ avvisi: 0, immaginiRender: 1 });
  const link = letto.getPage(1).node.lookup(PDFName.of("Annots"), PDFArray).lookup(0, PDFDict);
  const ref = link.lookup(PDFName.of("Dest"), PDFArray).get(0);
  expect(letto.getPages().slice(2).some(p => p.ref === ref)).toBe(true);
  const sintesi = letto.getPages().find(p => p.ref === ref)!;
  const tavola = sintesi.node.lookup(PDFName.of("Annots"), PDFArray).lookup(0, PDFDict)
    .lookup(PDFName.of("Dest"), PDFArray).get(0);
  expect(letto.getPages().findIndex(p=>p.ref===tavola)).toBeGreaterThan(letto.getPages().indexOf(sintesi));
  for (const pagina of letto.getPages()) {
    const annotazioni = pagina.node.Annots();
    for(let i=0; i<(annotazioni?.size() ?? 0); i++){
      const destinazione = annotazioni!.lookup(i,PDFDict).lookupMaybe(PDFName.of("Dest"),PDFArray);
      if(destinazione) expect(letto.getPages().some(p=>p.ref===destinazione.get(0))).toBe(true);
    }
  }
  if (process.env.PLANIMETRIA_PDF_QA) fs.writeFileSync(process.env.PLANIMETRIA_PDF_QA, esito.dati);
}, 20000);

it("scarica una bozza marcata su ogni pagina con rilievo, affacci, opere registrate e tavole impianti separate", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento = bagnoDaVerificare();
  const piano = documento.livelli[0];
  piano.riscontroScala = { stato: "da_verificare" };
  const variante = { ...structuredClone(piano.fatto), id: "variante", nome: "Variante" };
  const stanza = variante.locali[0];
  stanza.superficieDichiarataMq = 8;
  variante.locali.push({ ...stanza, nome: "Balcone di prova", id: "esterno", destinazione: "balcone", contorno: [{ x: 0, y: 500 }, { x: 200, y: 500 }, { x: 200, y: 600 }, { x: 0, y: 600 }], superficieDichiarataMq: 2 });
  variante.elementi.push(...["presa", "quadro_elettrico", "caldaia", "termosifone"].map((tipo, i) => ({ ...variante.elementi[0], tipo, id: "imp-" + i, posizione: { x: 30 + i * 20, y: 70 } })));
  piano.proposte.push(variante);
  documento.letturaDocumento!.sorgente = { percorso: "esempio.png", nome: "Disegno acquisito", foglio: { x: 0, y: 0, larghezza: 1, altezza: 1 } };
  documento.letturaDocumento!.verifiche!.push({ id: "affaccio-raster-prova", tipo: "geometria", descrizione: "Verificare il doppio tratto", zoneFoto: [{ x: .1, y: .2, larghezza: .6, altezza: .1 }] });
  const prima = structuredClone(documento);
  const esito = await esportaFascicolo({ ...dati(), modalita: "preliminare", ambito: "progetto:variante", documento, leggiDocumentoOriginale: async () => pixel() });
  const pdf = await PDFDocument.load(esito.dati);
  const pagine = pdf.getPages().map(p => p.node.lookup(PDFName.of("Contents"), PDFArray).asArray()
    .map(ref => inflateSync((pdf.context.lookup(ref) as PDFRawStream).getContents()).toString("latin1")).join("\n"))
    .map(s => Array.from(s.matchAll(/<([a-f0-9]+)> Tj/gi), m => Buffer.from(m[1], "hex").toString("latin1")).join(" "));
  expect(pagine.every(s => s.includes("BOZZA PRELIMINARE"))).toBe(true);
  const visteStimate = pagine.map((s, i) => ({ s, page: pdf.getPage(i) })).filter(({ s }) => s.includes("Anteprima 3D locale stimata"));
  expect(visteStimate).toHaveLength(2);
  const visteAmbienti = pagine.filter(s => s.includes("Anteprima 3D stimata degli arredi e dei sanitari"));
  expect(visteAmbienti).toHaveLength(1);
  expect(esito.vistePiano3D).toBe(visteStimate.length + visteAmbienti.length);
  expect(visteStimate[0].s).toContain("Pianta arredata dall");
  expect(visteStimate[1].s).toContain("Spaccato arredato");
  for (const { page } of visteStimate) expect(page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)?.keys().length).toBeGreaterThan(0);
  expect(immagini.viste.some(v => v.soffitto === false && Number.isFinite(v.telecamera.campoVerticale))).toBe(true);

  const rilievo = pagine.find(s => s.includes("Lo scarto confronta"));
  expect(rilievo).toContain("Affacci e ambienti esterni");
  expect(rilievo).toContain("Totale esterni nel disegno: 2 m²");
  expect(rilievo).toContain("Pareti indicate da demolire: 0");
  expect(pagine.some(s => s.includes("I riquadri individuano"))).toBe(true);
  expect(pagine.some(s => s.includes("Riscaldamento e radiante") && s.includes("Termosifone") && !s.includes("Quadro elettrico"))).toBe(true);
  expect(pagine.some(s => s.includes("Reti e punti impianto") && s.includes("Quadro elettrico") && !s.includes("Termosifone"))).toBe(true);
  expect(pagine.some(s => s.includes("Correzioni aperte sul modello") && s.includes("scala del modello"))).toBe(true);
  expect(documento).toEqual(prima);
  await expect(esportaFascicolo({ ...dati(), documento })).rejects.toThrow(/Prima di PDF/);
}, 20000);


it("il preliminare solo 2D evita le catture locali e conserva le tavole e i controlli", async () => {
  vi.stubGlobal("crypto", webcrypto);
  immagini.catture = 0;
  const res = await esportaFascicolo({ ...dati(), documento: bagnoDaVerificare(), modalita: "preliminare", viste3DPreliminari: false });
  expect(immagini.catture).toBe(0);
  expect(res.pagine).toBeGreaterThan(4);
  expect(res.avvisi).toBe(0);
  expect(res.vistePiano3D).toBe(0);
});

it("allega input, fonte e risultati dei calcoli senza perdere precisione e segnala il disegno modificato",async()=>{
 const documento=bagnoDaVerificare(),piano=documento.livelli[0];
 piano.proposte=[{...structuredClone(piano.fatto),id:"A",nome:"Proposta"}];
 const calcolato=salvaCalcoliCasa(documento,piano.id,"A",{schema:1,fonte:"Schede di collaudo dichiarate",aggiornatoIl:"2026-11-28",
  termico:{metodo:"specifico",superficieMq:100,caricoSpecificoWmq:50,potenzaGeneratoreKw:6},
  elettrico:{resistivitaOperativaOhmMm2M:.0225}});
 const scrittura=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  await esportaFascicolo({...dati(),documento:calcolato,ambito:"progetto:A",modalita:"preliminare",viste3DPreliminari:false});
  let testi=scrittura.mock.calls.map(([s])=>s).join("\n");
  expect(testi).toContain("Schede di collaudo dichiarate");
  expect(testi).toContain("0,0225 ohm");expect(testi).toContain("Carico termico preliminare: 5 kW");
  expect(testi).toContain("(1-eta)");
  // la risposta in parole viene prima dei dati e della formula
  expect(testi).toContain("Per scaldarla servono circa 5 kW. Il generatore scelto basta: avanzano 1 kW.");
  expect(testi.indexOf("Per scaldarla servono")).toBeLessThan(testi.indexOf("Carico termico preliminare: 5 kW"));
  expect(testi).toContain("Dati mancanti:");
  calcolato.livelli[0].proposte[0].locali[0].altezza+=10;
  scrittura.mockClear();
  await esportaFascicolo({...dati(),documento:calcolato,ambito:"progetto:A",modalita:"preliminare",viste3DPreliminari:false});
  testi=scrittura.mock.calls.map(([s])=>s).join("\n");expect(testi).toContain("MODELLO MODIFICATO");
  // numeri di un altro disegno: nessuna risposta data per buona
  expect(testi).not.toContain("Per scaldarla servono");
 }finally{scrittura.mockRestore();}
});

it("conta le aperture che la casa avrà e dice a parte quelle che spariscono",async()=>{
 const documento=piantaCollaudoConVariante();
 const {presenti,daRimuovere}=contaAperture(documento.livelli[0].proposte[0]);
 expect(daRimuovere).toBe(1);
 const scrittura=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  await esportaFascicolo({...dati(),documento,ambito:"progetto:A",modalita:"preliminare",viste3DPreliminari:false});
  const testi=scrittura.mock.calls.map(([s])=>s);
  expect(testi.some(s=>s.includes(`${presenti} aperture, 1 da rimuovere`))).toBe(true);
  expect(testi.filter(s=>s.includes(`${presenti+1} aperture`))).toEqual([]);
 }finally{scrittura.mockRestore();}
});

it("con fotovoltaico include copertura e reti 3D dello stesso modello e rispetta il solo 2D", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const documento=bagnoDaVerificare(), piano=documento.livelli[0];
  piano.tetto={tipo:"piano",pendenza:0,sporto:0,fotovoltaico:{potenzaPannelloW:430,pannelliMax:2}};
  piano.fatto.elementi.push(...["quadro_elettrico","inverter","campo_fotovoltaico"].map((tipo,i)=>({
    ...piano.fatto.elementi[0],tipo,id:"energia-test-"+i,posizione:{x:50+i*30,y:50},
  })));
  const scrittura=vi.spyOn(PDFPage.prototype,"drawText");
  await esportaFascicolo({...dati(),documento,modalita:"preliminare"});
  expect(scrittura.mock.calls.some(([t])=>t.includes("Copertura e fotovoltaico in 3D"))).toBe(true);
  expect(scrittura.mock.calls.some(([t])=>t.includes("Percorsi impiantistici in 3D"))).toBe(true);
  expect(immagini.viste.some(v=>v.soffitto===true && v.scena?.mesh.some(m=>m.nome?.includes("fotovoltaic")))).toBe(true);
  expect(immagini.viste.some(v=>v.scena?.impianti?.some(r=>r.linea==="fotovoltaica_dc"))).toBe(true);
  scrittura.mockRestore();
  immagini.viste.length=0;
  await esportaFascicolo({...dati(),documento,modalita:"preliminare",viste3DPreliminari:false});
  expect(immagini.viste).toHaveLength(0);
});
