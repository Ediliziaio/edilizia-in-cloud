import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFPage, PDFDocument } from "pdf-lib";
import { prospettoQuotato, sezioneEdificio, disegnoInDxf, disegnoInSvg } from "@/lib/planimetrie/prospetti";
import { accodaTavole } from "@/lib/planimetrie/tavole";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { StatoPianta } from "../../../shared/planimetrie/modello.ts";
const PT=72/25.4;
const stato=structuredClone(bilocale.livelli[0].fatto) as StatoPianta;
stato.locali.push({...stato.locali[0],id:"terrazzo",destinazione:"terrazzo"});
const piani=[{id:"pt",nome:"Piano dell'interno 6",quota:0,stato}];
const disegni=[prospettoQuotato(piani,"sud"),sezioneEdificio(piani,{asse:"orizzontale",valore:200},"Sezione B-B")];
afterEach(()=>vi.restoreAllMocks());
describe("avvisi interamente dentro le tavole",()=>{
 it.each([50,100,200])("a scala 1:%s le note rispettano entrambi i margini e le righe con le metriche reali PDF",async scala=>{
  const spy=vi.spyOn(PDFPage.prototype,"drawText");
  const risultato=await accodaTavole(null,disegni,{formato:"A4",scala,intestazione:"Interno 6"});
  const pdf=await PDFDocument.load(risultato.dati),pagine=pdf.getPages();
  const avvisi=new Set(disegni.flatMap(d=>d.avvisi??[]));
  const note=spy.mock.calls.filter(([testo])=>avvisi.has(testo));expect(note.length).toBeGreaterThan(0);
  for(const [testo,opzioni] of note){
   const p=spy.mock.contexts[spy.mock.calls.findIndex(c=>c[0]===testo&&c[1]===opzioni)] as PDFPage;
   const larghezza=opzioni!.font!.widthOfTextAtSize(testo,opzioni!.size!);
   expect(opzioni!.x).toBeGreaterThanOrEqual(10*PT);
   expect(opzioni!.x!+larghezza).toBeLessThanOrEqual(p.getWidth()-10*PT);
   expect(opzioni!.y).toBeGreaterThan(18*PT);
   expect(opzioni!.y!+opzioni!.size!).toBeLessThan(p.getHeight()-22*PT);
  }
  expect(pagine.length).toBeGreaterThan(0);
 });
 it("SVG e DXF condividono l'ancoraggio iniziale, mentre geometria e numeri delle quote restano gli stessi",()=>{
  const senzaAvvisi=(d:typeof disegni[number])=>d.primitive.filter(p=>p.tipo!=="testo"||!d.avvisi?.includes(p.testo));
  expect(senzaAvvisi(prospettoQuotato(piani,"sud"))).toEqual(senzaAvvisi(prospettoQuotato(piani,"sud",{nord:0})));
  for(const d of disegni){
   const note=d.primitive.filter(p=>p.tipo==="testo"&&d.avvisi?.includes(p.testo));
   expect(note.every(p=>p.tipo==="testo"&&p.ancora==="inizio"&&p.u>=d.minU)).toBe(true);
   const svg=disegnoInSvg(d,100).svg;
   for(const p of note)if(p.tipo==="testo")expect(svg).toContain(`text-anchor="start">${p.testo.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</text>`);
   const dxf=new TextDecoder().decode(disegnoInDxf(d));
   for(const n of note)if(n.tipo==="testo"){
    const entities=[...dxf.matchAll(/(?:^|\r?\n) *0\r?\nTEXT\r?\n([\s\S]*?)(?=\r?\n *0\r?\n[A-Z_]+\r?\n|$)/g)].map(m=>m[1]);
    const entity=entities.find(e=>e.includes(n.testo));
    expect(entity).toBeDefined();
    const align=entity!.match(/\r?\n *72\r?\n *([0-9]+)/);
    expect(align?Number(align[1]):0).toBe(0);
   }
   expect(dxf).not.toContain("NaN");
  }
 });
});
