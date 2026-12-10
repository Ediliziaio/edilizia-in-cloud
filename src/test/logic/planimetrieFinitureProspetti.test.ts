import { describe, expect, it } from "vitest";
import { statoVuoto, type StatoPianta } from "../../../shared/planimetrie/modello.ts";
import type { FinituraZona } from "../../../shared/planimetrie/superficiFiniture.ts";
import { finitureInAlzato, finitureInSezione } from "@/lib/planimetrie/prospettiFiniture";
import { disegnoInSvg, disegnoInDxf, prospetto, sezione, sezioneEdificio, type Primitiva } from "@/lib/planimetrie/prospetti";
const ref={asse:{x:1,y:0},sguardo:{x:0,y:1}};
const rect=(x0:number,y0:number,x1:number,y1:number)=>[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
const area=(p:Primitiva)=>p.tipo==="poligono"?Math.abs(p.punti.reduce((s,a,i)=>{const b=p.punti[(i+1)%p.punti.length];return s+a.u*b.z-b.u*a.z;},0))/2:0;
function muro():StatoPianta {
 const s=statoVuoto();s.muri=[{id:"m",p1:{x:0,y:0},p2:{x:400,y:0},spessore:20,altezza:300,tipo:"esterno",stato:"esistente",origine:"rilevata"}];
 s.superficiFiniture=[{id:"f",nome:"Rivestimento",tipo:"parete",muroId:"m",faccia:"destra",daCm:0,aCm:400,quotaInferioreCm:0,quotaSuperioreCm:300,origine:"rilevata",colore:"#2468ab",strati:[{id:"base",nome:"Base",origine:"rilevata",funzione:"intonaco",spessoreCm:3,colore:"#aabbcc"},{id:"vista",nome:"Vista",origine:"rilevata",funzione:"finitura",spessoreCm:2,colore:"#2468ab"}]}];return s;
}
function zona(tipo:"pavimento"|"soffitto"|"esterno"="pavimento",quota=0):FinituraZona {
 return{id:tipo,nome:tipo,tipo,quotaCm:quota,poligono:rect(0,0,400,400),fori:[rect(150,100,250,300)],origine:"rilevata",strati:[{id:"s",nome:"Strato",funzione:"finitura",origine:"rilevata",spessoreCm:5}]};
}
describe("finiture reali nei prospetti e nelle sezioni",()=>{
 it("taglia i due strati della faccia esatta con spessore reale, senza sommare il muro",()=>{
  const s=muro(),p=finitureInSezione(s,{x:50,y:0},{asse:{x:0,y:-1},sguardo:{x:1,y:0}});
  expect(p.filter(q=>q.tipo==="poligono").map(area)).toEqual([900,600]);
  const strati=p.filter((q):q is Extract<Primitiva,{tipo:"poligono"}>=>q.tipo==="poligono");
  expect(Math.min(...strati[0].punti.map(q=>q.u))).toBe(10);expect(Math.max(...strati[1].punti.map(q=>q.u))).toBe(15);
  expect(strati[0].colore).toBe("#aabbcc");
 });
 it("il colore dell'ultimo strato prevale sulla tinta di superficie come nel modello 3D",()=>{
  const s=muro();s.superficiFiniture![0].colore="#ff0000";
  expect(finitureInAlzato(s,ref,s.muri).every(p=>p.colore==="#2468ab")).toBe(true);
  s.superficiFiniture![0].strati[1].colore=undefined;
  const p=finitureInSezione(s,{x:50,y:0},{asse:{x:0,y:-1},sguardo:{x:1,y:0}});
  expect(p.find(p=>p.stratoId==="vista")?.colore).toBe("#ff0000");
 });
 it("la sezione obliqua accorcia il profilo con il seno dell'angolo del taglio",()=>{
  const s=muro(),v=1/Math.SQRT2,p=finitureInSezione(s,{x:50,y:0},{asse:{x:v,y:v},sguardo:{x:-v,y:v}});
  expect(p.reduce((n,q)=>n+area(q),0)).toBeCloseTo(5*Math.SQRT2*300,5);
 });
 it("non colloca strati successivi al primo spessore ignoto e dichiara il dato mancante",()=>{
  const s=muro(),f=s.superficiFiniture![0];f.strati=[f.strati[0],{...f.strati[1],spessoreCm:undefined},{id:"non-posizionabile",nome:"Strato noto ma quota ignota",funzione:"finitura",origine:"rilevata",spessoreCm:7}];
  const p=finitureInSezione(s,{x:50,y:0},{asse:{x:0,y:-1},sguardo:{x:1,y:0}});
  expect(p.filter(q=>q.tipo==="poligono").reduce((n,q)=>n+area(q),0)).toBe(900);
  expect(p.some(q=>q.stratoId==="non-posizionabile")).toBe(false);expect(p.some(q=>q.tipo==="linea"&&q.stratoId==="vista")).toBe(true);
  expect(sezione(s,{asse:"verticale",valore:50}).avvisi).toContain("Stratigrafia da definire. Nessuno spessore viene supposto.");
 });
 it("pavimento con foro e soffitto: applica lo spessore nelle direzioni corrette e mantiene il vuoto",()=>{
  const s=statoVuoto();s.superficiFiniture=[zona(),zona("soffitto",300)];
  const p=finitureInSezione(s,{x:0,y:200},ref),floor=p.filter(q=>q.superficieId==="pavimento"),ceil=p.filter(q=>q.superficieId==="soffitto");
  expect(floor.reduce((n,q)=>n+area(q),0)).toBe(1500);expect(ceil.reduce((n,q)=>n+area(q),0)).toBe(1500);
  for(const q of floor)if(q.tipo==="poligono")expect(q.punti.every(p=>p.z>=0&&p.z<=5)).toBe(true);
  for(const q of ceil)if(q.tipo==="poligono")expect(q.punti.every(p=>p.z>=295&&p.z<=300)).toBe(true);
  for(const q of p)if(q.tipo==="poligono")expect(q.punti.every(p=>p.u<=150)||q.punti.every(p=>p.u>=250)).toBe(true);
 });
 it("il foro di una zona rimane netto anche con taglio diagonale",()=>{
  const s=statoVuoto();s.superficiFiniture=[zona()];const v=1/Math.SQRT2;
  const p=finitureInSezione(s,{x:0,y:0},{asse:{x:v,y:v},sguardo:{x:-v,y:v}});
  expect(p.reduce((n,q)=>n+area(q),0)).toBeCloseTo(300*Math.SQRT2*5,5);
 });
 it("le sovrapposizioni sono ritagliate prima del taglio e non sommano due pacchetti sulla stessa zona",()=>{
  const s=statoVuoto(),a=zona();a.fori=[];const b:FinituraZona={...zona(),id:"sopra",poligono:rect(100,0,300,400),fori:[]};
  s.superficiFiniture=[a,b];const p=finitureInSezione(s,{x:0,y:200},ref);
  expect(p.filter(q=>q.superficieId==="pavimento").reduce((n,q)=>n+area(q),0)).toBe(1000);
  expect(p.filter(q=>q.superficieId==="sopra").reduce((n,q)=>n+area(q),0)).toBe(1000);
 });
 it("proietta solo la faccia rivolta all'esterno e detrae l'apertura senza colorare il serramento",()=>{
  const s=muro();s.aperture=[{id:"a",muroId:"m",tipo:"finestra",offset:100,larghezza:100,davanzale:100,altezza:100,origine:"rilevata",manovra:"nessuna",stato:"esistente"}];
  const p=finitureInAlzato(s,ref,s.muri);expect(p.reduce((n,q)=>n+area(q),0)).toBe(110000);
  const d=prospetto(s,"sud",undefined,{nord:0});expect(d.primitive.some(q=>q.superficieId==="f")).toBe(true);
  expect(d.primitive.findIndex(q=>q.superficieId==="f")).toBeLessThan(d.primitive.findIndex(q=>q.tipo==="rett"&&q.stile==="vetro"));
  s.superficiFiniture![0]={...s.superficiFiniture![0],tipo:"parete",muroId:"m",faccia:"sinistra",daCm:0,aCm:400,quotaInferioreCm:0,quotaSuperioreCm:300};expect(finitureInAlzato(s,ref,s.muri)).toHaveLength(0);
 });
 it("l'ostacolo davanti ritaglia la facciata lontana senza lasciare contorni o colore attraverso il muro",()=>{
  const s=muro();s.muri.push({...s.muri[0],id:"davanti",p1:{x:0,y:-50},p2:{x:200,y:-50}});
  const p=finitureInAlzato(s,ref,s.muri);expect(p.reduce((n,q)=>n+area(q),0)).toBe(60000);
  for(const q of p)if(q.tipo==="poligono")expect(Math.min(...q.punti.map(p=>p.u))).toBeGreaterThanOrEqual(200);
 });
 it("l'occlusione conserva la porzione sopra un muro anteriore più basso",()=>{
  const s=muro();s.muri.push({...s.muri[0],id:"basso",p1:{x:0,y:-50},p2:{x:200,y:-50},altezza:100});
  expect(finitureInAlzato(s,ref,s.muri).reduce((n,q)=>n+area(q),0)).toBe(100000);
 });
 it("sezioni multipiano traslano anche finiture e strati, export SVG e DXF li conservano",()=>{
  const s=muro(),d=sezioneEdificio([{id:"a",nome:"Terra",quota:0,stato:s},{id:"b",nome:"Primo",quota:300,stato:s}],{asse:"verticale",valore:50});
  const p=d.primitive.filter(q=>q.superficieId==="f");expect(p.some(q=>q.tipo==="poligono"&&q.punti.every(p=>p.z>=300))).toBe(true);
  expect(disegnoInSvg(d).svg).toContain('fill="#aabbcc"');const cad=new TextDecoder().decode(disegnoInDxf(d));expect(cad).toContain("STRATI");expect(cad).not.toContain("NaN");
 });
});
