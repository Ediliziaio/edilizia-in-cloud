import { describe, expect, it } from "vitest";
import { nuovaPlanimetria, statoVuoto, validaPlanimetria } from "../../../shared/planimetrie/modello";
import type { ElementoLetturaTavola } from "../../../shared/planimetrie/letturaAssistita";
import { preparaRicostruzioneTavola } from "@/lib/planimetrie/ricostruzioneTavola";
import { destinazioneDa } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import tracceFoto6 from "../fixtures/planimetrie/tracce-foto6.json";

function esempio(){
 const d=nuovaPlanimetria(), p=d.livelli[0];
 p.ricalco={percorso:"azienda/ricalco/tavola.png",x:0,y:0,larghezzaCm:1000,proporzione:.7,opacita:.7,calibrata:false};
 const tratto=(id:string,tipo:"muro"|"porta",x1:number,y1:number,x2:number,y2:number):ElementoLetturaTavola=>({id,tipo,stato:"da_verificare",zona:{x:.05,y:.05,larghezza:.9,altezza:.85},tratto:{da:{x:x1,y:y1},a:{x:x2,y:y2},spessore:.02}});
 p.letturaAssistita={percorso:p.ricalco.percorso,elementi:[
   tratto("porta","porta",.3,.2,.4,.2),
   tratto("alto","muro",.1,.2,.8,.2),tratto("dx","muro",.8,.2,.8,.8),
   tratto("basso","muro",.8,.8,.1,.8),tratto("sx","muro",.1,.8,.1,.2),
   {id:"etichetta",tipo:"locale",nome:"BATHROOM",stato:"da_verificare",zona:{x:.35,y:.4,larghezza:.1,altezza:.05}},
 ]};
 d.livelli.push({id:"p1",nome:"Altro piano",quota:300,fatto:statoVuoto(),proposte:[]});
 return d;
}

describe("ricostruzione nativa selezionata",()=>{
 it("prepara muri prima dei vani, chiude i locali e conserva originale, scala e altro piano",()=>{
  const d=esempio(), prima=structuredClone(d),p=d.livelli[0];
  const r=preparaRicostruzioneTavola(d,p.id,p.letturaAssistita!.elementi.map(e=>e.id).reverse(),true);
  expect(d).toEqual(prima);expect(r.sospesi).toEqual([]);expect(r.applicati).toHaveLength(6);
  expect(r.documento.livelli[0].fatto.aperture).toMatchObject([{tipo:"porta",larghezza:100,origine:"stimata"}]);
  expect(r.documento.livelli[0].fatto.locali).toMatchObject([{nome:"BATHROOM",destinazione:"bagno"}]);
  expect(r.stanzeChiuse).toBe(1);expect(r.scalaIndicativa).toBe(true);
  expect(r.documento.livelli[1]).toBe(d.livelli[1]);
  expect(validaPlanimetria(r.documento).ok).toBe(true);
  expect(preparaRicostruzioneTavola(r.documento,p.id,r.applicati,true).applicati).toEqual([]);
 });
 it("lascia aperte le letture senza sostegno o senza scala e rifiuta selezioni estranee",()=>{
  const d=esempio();
  const nonCalibrata=preparaRicostruzioneTavola(d,"pt",["alto"]);
  expect(nonCalibrata.applicati).toEqual([]);expect(nonCalibrata.sospesi[0].motivo).toMatch(/scala/);
  const r=preparaRicostruzioneTavola(d,"pt",["porta"],true);
  expect(r.documento).toBe(d);expect(r.sospesi[0].motivo).toMatch(/parete/);
  expect(()=>preparaRicostruzioneTavola(d,"pt",["inesistente"],true)).toThrow(/appartiene/);
  expect(()=>preparaRicostruzioneTavola(d,"pt",["alto","alto"],true)).toThrow(/una sola volta/);
 });
 it.each([["BATHROOM","bagno"],["LAUNDRY","lavanderia"],["BACK PORCH","terrazzo"],["TERRACE","terrazzo"],["DINING ROOM","soggiorno"],["FOYER","ingresso"],["PANTRY","ripostiglio"]])("riconosce la destinazione %s senza traduzioni dell’operatore",(nome,tipo)=>{
  expect(destinazioneDa(undefined,nome)).toBe(tipo);
 });
 it("blocca l’applicazione indiscriminata delle tracce della foto colorata che producono micro-locali",()=>{
  const d=nuovaPlanimetria(),p=d.livelli[0];
  p.ricalco={percorso:"azienda/ricalco/foto6.jpg",x:0,y:0,larghezzaCm:1500,proporzione:388/334,opacita:.7,calibrata:false};
  p.letturaAssistita={percorso:p.ricalco.percorso,elementi:structuredClone(tracceFoto6) as ElementoLetturaTavola[]};
  const r=preparaRicostruzioneTavola(d,p.id,p.letturaAssistita.elementi.map(e=>e.id),true);
  expect(r.criticita.some(m=>m.includes("piccoli contorni"))).toBe(true);
  expect(r.applicabile).toBe(false);
  expect(d.livelli[0].fatto.locali).toEqual([]);
 });
});
