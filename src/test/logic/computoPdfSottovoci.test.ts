import { describe, expect, it } from "vitest";
import { leggiPdfTabellare } from "@/lib/computo/pdfTabellare";
import { leggiPdfTabellare as lettoreBackend } from "../../../supabase/functions/_shared/computoPdfTabellare";
import { leggiPdfSottovoci } from "../../../supabase/functions/_shared/computoPdfSottovoci";
import { completaDescrizioniTariffarie, perimetroComputoPdf } from "../../../supabase/functions/_shared/computoPdfContesto";
import { computoComeEstrazione, type ComputoVoceStrutturata } from "@/lib/computo/computoStrutturato";
import { daComputoStrutturato } from "@/lib/computo/importaVoci";
import { generaDistinta } from "@/lib/distinta/generaDistinta";
import { rigaDaVoce } from "@/lib/computo/computoDaVoci";
import type { PdfPaginaPosizionata, PdfPezzoTesto } from "@/lib/computo/primusPdf";

const p = (x: number, y: number, text: string, right = x + text.length * 4): PdfPezzoTesto => ({ x, y, text, right });
const header = () => [p(45,737,"COMPUTO METRICO ESTIMATIVO"),p(63,679,"N."),p(49,669,"ARTICOLO"),p(163,674,"INDICAZIONE DEI LAVORI E DELLE PROVVISTE"),p(399,674,"QUANTITA'",439),p(461,674,"PREZZO",490),p(518,674,"IMPORTO",552)];
const sottovoci = (): PdfPaginaPosizionata[] => [
  {page:1,items:[...header(),p(32,640,"01.A12.C90"),p(120,640,"Posa in opera di zoccolino"),p(32,610,"740"),p(120,610,"In legno"),p(32,600,"01.A12.C90.005"),p(108,570,"Parete A"),p(425,570,"10,00"),p(358,540,"Totale m"),p(425,540,"10,00"),p(490,540,"2,00"),p(540,540,"20,00")]},
  {page:2,items:[...header(),p(32,610,"750"),p(120,610,"In legno variante successiva"),p(32,600,"01.A12.C90.005"),p(108,570,"Parete B"),p(425,570,"5,00"),p(358,540,"Totale m"),p(425,540,"5,00"),p(490,540,"2,00"),p(540,540,"10,00"),p(316,200,"Importo Lavori Euro"),p(540,200,"30,00")]},
];
const rigaBase = (extra: Partial<ComputoVoceStrutturata> = {}): ComputoVoceStrutturata => ({
  numero_ordine:"1",codici:["E050.11.1.2"],codice_tariffa:"E050.11.1.2",descrizione:"Fornitura e posa di cavo resistente al fuoco; sezione 3G2,5",descrizione_troncata:false,
  unita_misura:"m",quantita:140,prezzo_unitario:4.84,importo:677.6,sezione:"Elettrico",categoria:null,super_categoria:null,sotto_categoria:null,
  is_sicurezza:false,is_detrazione:false,a_corpo:false,misure:[],pagina:2,avvisi:[],...extra,
});

describe("PDF con definizioni e sottovoci, lettura condivisa", () => {
  it("browser e backend importano la stessa funzione", () => expect(leggiPdfTabellare).toBe(lettoreBackend));
  it("legge le varianti con la definizione comune anche nella pagina successiva", () => {
    const r=leggiPdfSottovoci(sottovoci())!;expect(r.voci).toHaveLength(2);expect(r.totale_dichiarato).toBe(30);
    expect(r.voci[1]).toMatchObject({numero_ordine:"750",codice_tariffa:"01.A12.C90.005",quantita:5,importo:10,misure:[]});
    expect(r.voci[1].descrizione).toContain("Posa in opera di zoccolino");
    expect(r.voci[1].provenienza_documentale?.posizione).toContain("definizione 01.A12.C90 pagina 1");
  });
  it("mantiene una voce aperta fino al totale della pagina successiva", () => {
    const pg=sottovoci();const chiusura=pg[0].items.filter(i=>i.y===540);pg[0].items=pg[0].items.filter(i=>i.y!==540);
    pg[1].items.push(...chiusura.map(i=>({...i,y:650})));expect(leggiPdfSottovoci(pg)?.voci).toHaveLength(2);
  });
  it.each(["senza-totale-documento","senza-totale-voce","numero-duplicato","quantita-illeggibile"])("rifiuta il documento %s", caso => {
    const pg=sottovoci();
    if(caso==="senza-totale-documento")pg[1].items=pg[1].items.filter(i=>i.y!==200);
    if(caso==="senza-totale-voce")pg[0].items=pg[0].items.filter(i=>i.y!==540);
    if(caso==="numero-duplicato")pg[1].items=pg[1].items.map(i=>i.text==="750"?{...i,text:"740"}:i);
    if(caso==="quantita-illeggibile")pg[0].items=pg[0].items.map(i=>i.x===425&&i.y===540?{...i,text:"1O,OO"}:i);
    expect(leggiPdfSottovoci(pg)).toBeNull();
  });
  it("non eredita una definizione di codice estraneo", () => {
    const pg=sottovoci();pg[1].items=pg[1].items.map(i=>i.text==="01.A12.C90.005"?{...i,text:"G.110.011"}:i);
    const r=leggiPdfSottovoci(pg)!;expect(r.voci[1].descrizione).not.toContain("Posa in opera");
  });
  it("conserva gli importi stampati discordanti e li segnala", () => {
    const pg=sottovoci();pg[0].items=pg[0].items.map(i=>i.x===540&&i.y===540?{...i,text:"19,00"}:i);pg[1].items=pg[1].items.map(i=>i.y===200&&i.x===540?{...i,text:"29,00"}:i);
    const r=leggiPdfSottovoci(pg)!;expect(r.voci[0]).toMatchObject({quantita:10,prezzo_unitario:2,importo:19});expect(r.voci[0].avvisi).not.toEqual([]);
  });
  it("la definizione di sola posa impedisce un acquisto anche quando la variante cita il materiale", () => {
    const r=leggiPdfSottovoci(sottovoci())!;const voci=daComputoStrutturato(r,"test.pdf").voci;
    const materiali=generaDistinta({voci:voci.map((v,i)=>({id:v.id,...rigaDaVoce(v,i).voce})),scomposizioni:[]});
    expect(materiali.righe).toEqual([]);
  });
  it("il formato backend conserva note e provenienza della famiglia", () => {
    const r=leggiPdfSottovoci(sottovoci())!;const server=computoComeEstrazione(r);
    expect(server.avvisi_lettura).toEqual(r.avvisi);
    expect(server.capitoli.flatMap(c=>c.voci)[1].provenienza_documentale).toMatchObject({posizione:expect.stringContaining("pagina 1")});
  });
});

describe("Descrizioni abbreviate e distinta dei quadri", () => {
  it("riporta la famiglia e sostituisce la sezione precedente senza cambiarne il dato", () => {
    const base=rigaBase(), seconda=rigaBase({numero_ordine:"2",codice_tariffa:"E050.11.1.3",descrizione:"sezione 3G4",pagina:3});
    completaDescrizioniTariffarie([base,seconda]);expect(seconda.descrizione).toContain("resistente al fuoco");expect(seconda.descrizione).toContain("3G4");expect(seconda.descrizione).not.toContain("3G2,5");
    expect(seconda.quantita).toBe(140);expect(seconda.provenienza_documentale?.posizione).toContain("pagina 2");
  });
  it.each([{codice_tariffa:"E050.12.1.3"},{sezione:"Altro edificio"}])("non copia il contesto da un'altra famiglia o sezione: %j", extra => {
    const b=rigaBase({numero_ordine:"2",codice_tariffa:"E050.11.1.3",descrizione:"sezione 3G4",...extra});completaDescrizioniTariffarie([rigaBase(),b]);
    expect(b.descrizione).toBe("sezione 3G4");expect(b.avvisi.join(" ")).toContain("senza definizione");
  });
  it("due quadri con configurazioni diverse restano distinti; quelli identici sommano soltanto le quantità", () => {
    const voci=[{id:"a",descrizione_breve:"Fornitura e posa in opera di quadro elettrico IP55 600x1000 mm",unita_misura:"n.",quantita:1},
      {id:"b",descrizione_breve:"Fornitura e posa in opera di quadro elettrico IP65 800x1800 mm",unita_misura:"n.",quantita:2},
      {id:"c",descrizione_breve:"Fornitura e posa in opera di quadro elettrico IP55 600x1000 mm",unita_misura:"n.",quantita:3}];
    const r=generaDistinta({voci,scomposizioni:[]});expect(r.righe).toHaveLength(2);
    expect(r.righe.find(m=>m.specifiche?.includes("IP55"))?.quantita_netta).toBe(4);
    expect(r.righe.every(m=>m.verifica_acquisto?.stato==="da_verificare")).toBe(true);
  });
});

describe("Perimetro delle analisi prezzi", () => {
  const principale: PdfPaginaPosizionata = {page:1,items:[p(100,800,"COMPUTO METRICO ESTIMATIVO"),p(100,700,"Sommano Vedi analisi 1"),p(100,600,"Sommano"),p(500,600,"30,00")]};
  const analisi: PdfPaginaPosizionata = {page:2,items:[p(100,800,"ANALISI PREZZO A CORPO n. 1 INTERVENTO")]};
  it("le analisi allegate non diventano una seconda lista di lavori", () => expect(perimetroComputoPdf([principale,analisi])).toEqual({pagine:[principale],escluse:1}));
  it("non scarta un secondo computo presente dopo un'analisi", () => {
    const pg=[principale,analisi,{...principale,page:3}];expect(perimetroComputoPdf(pg)).toEqual({pagine:pg,escluse:0});
  });
  it("un richiamo non collegato o un'analisi sola non giustificano il taglio", () => {
    const pg=[{page:1,items:[p(10,800,"COMPUTO METRICO ESTIMATIVO")]},analisi];expect(perimetroComputoPdf(pg).escluse).toBe(0);
    expect(perimetroComputoPdf([analisi]).escluse).toBe(0);
  });
  it("conserva il computo sicurezza successivo alle analisi soltanto con un totale congiunto esplicito", () => {
    const main={...principale,items:[...principale.items,p(100,500,"IN Importo a base d'asta"),p(500,500,"35,00")]};
    const safety={page:3,items:[p(100,800,"COMPUTO METRICO ESTIMATIVO"),p(100,780,"ONERI SICUREZZA")]};
    expect(perimetroComputoPdf([main,analisi,safety])).toEqual({pagine:[main,safety],escluse:1,pagineSicurezza:[3],totaleAtteso:35});
    expect(perimetroComputoPdf([principale,analisi,safety]).escluse).toBe(0);
  });
});
