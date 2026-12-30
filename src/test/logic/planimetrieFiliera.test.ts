import { expect,it } from "vitest";
import { readFileSync } from "node:fs";
import { dxfModello, ifcModello, modelloScambio } from "@/lib/planimetrie/scambio3d";
import { importaModello } from "@/lib/planimetrie/importaModello";
import { fornitureOfferta, residuo, scenario } from "@/lib/planimetrie/filiera";
import type { RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";
import type { Planimetria } from "../../../shared/planimetrie/modello";

const r:RigaProposta={chiave:"a",gruppoId:'["p","locale","stanza"]',stanza:"Bagno",genere:"fornitura",inclusa:true,prezzo:10,quantita:3.25,nome:"Gres",unita:"mq"};
it("separa materiali e posa e sottrae solo le quantità disponibili e in arrivo",()=>{
  expect(fornitureOfferta([r,{...r,genere:"posa"},{...r,inclusa:false},{...r,unita:"a corpo"}])).toEqual({locali:["stanza"],materiali:[{id:"a",materiale:"Gres",unita:"m²",quantita:3.25,confezioni:null}]});
  expect(residuo("3,25","0.1","1,125")).toBe(2.025);
  expect(residuo("1","2","")).toBe(0);
  expect(residuo("1","-1","")).toBeNull();
  expect(residuo("1.2345","","")).toBeNull();
});
it("usa il margine sul ricavo e conserva le righe escluse",()=>{
  const righe=[r,{...r,chiave:"b",inclusa:false}];
  expect(scenario(righe,{a:"10"},25)?.righe.map(v=>v.prezzo)).toEqual([13.34,10]);
  expect(scenario(righe,{},25)).toBeNull();
  expect(scenario(righe,{a:"10"},100)).toBeNull();
  expect(r.prezzo).toBe(10);
});
for(const nome of ["bilocale","trilocale"])it("rilegge solidi e contorni del "+nome,async()=>{
  const d=JSON.parse(readFileSync("shared/planimetrie/esempi/"+nome+".json","utf8")) as Planimetria;
  const m=modelloScambio(d,"fatto");
  const file=await ifcModello(m,"a","Casa");
  const p=importaModello("casa.ifc",file).livelli[0].fatto;
  expect(p.muri.length).toBe(m[0].muri.length);
  expect(p.aperture.map(a=>[a.offset,a.larghezza,a.altezza])).toEqual(m[0].muri.flatMap(v=>v.vani.map(a=>[a.offset,a.larghezza,a.altezza])));
  expect(p.locali.map(l=>l.contorno)).toEqual(m[0].locali.map(l=>l.contorno));
  expect(()=>importaModello("casa.ifc",file.replace(".LENGTHUNIT.,$",".LENGTHUNIT.,.MILLI."))).toThrow();
  expect(importaModello("casa.dxf",dxfModello(m)).livelli[0].fatto.locali.map(l=>l.contorno)).toEqual(p.locali.map(l=>l.contorno));
});
it("converte metri e millimetri in centimetri, rifiuta matrici incomplete",()=>{
  const w={dimensions:[4,2.7,0],transform:[1,0,0,0,0,1,0,0,0,0,1,0,2,1.35,0,1]};
  const muro=importaModello("r.json",JSON.stringify({walls:[w]})).livelli[0].fatto.muri[0];
  expect(muro.p2.x).toBe(400);
  expect(muro.altezza).toBe(270);
  expect(()=>importaModello("x.json",'{"walls":[{}]}')).toThrow();
  const f="0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n4000\n21\n0\n0\nENDSEC\n0\nEOF";
  expect(importaModello("x.dxf",f,0.1).livelli[0].fatto.muri[0].p2.x).toBe(400);
});

import { unisciPiani } from "@/lib/planimetrie/unisciPiani";
import { nuovaPlanimetria,statoVuoto } from "../../../shared/planimetrie/modello";
it("unisce modifiche indipendenti e blocca conflitti sulla stessa variante",()=>{
  const base=nuovaPlanimetria();
  base.livelli[0].proposte=["A","B"].map(id=>({...statoVuoto(),id,nome:id}));
  const locale=structuredClone(base),remota=structuredClone(base);
  locale.livelli[0].proposte[0].nome="Mia";
  remota.livelli[0].proposte[1].nome="Sua";
  expect(unisciPiani(base,locale,remota).livelli[0].proposte.map(p=>p.nome)).toEqual(["Mia","Sua"]);
  remota.livelli[0].proposte[0].nome="Altra";
  expect(()=>unisciPiani(base,locale,remota)).toThrow(/sovrapposte/);
  expect(locale.livelli[0].proposte[0].nome).toBe("Mia");
});
it("non appiattisce due piani DXF sovrapposti",async()=>{
  const d=JSON.parse(readFileSync("shared/planimetrie/esempi/bilocale.json","utf8")) as Planimetria;
  d.livelli.push({...structuredClone(d.livelli[0]),id:"primo",quota:310});
  const m=modelloScambio(d,"fatto");
  expect(()=>importaModello("p.dxf",dxfModello(m))).toThrow();
  const file=await ifcModello(m,"a","Test");
  expect(file).toContain(".LENGTHUNIT.,$,.METRE.");
  expect(importaModello("p.ifc",file).livelli.map(l=>l.quota)).toEqual([0,310]);
});

import { controllaFornitura } from "@/lib/planimetrie/coperturaFornitura";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";
it("non sottrae due volte i ricevimenti già compresi nell’ordine",()=>{
  const item={id:"a",name:"Gres",quantity:20,unita_misura:"m²",quantity_received:3};
  const ordine={order_item_id:"a",id:"ord",unit_of_measure:"m²",quantity:8,quantity_received:3,purchase_orders:{status:"inviato",id:"o"}} as ProcurementCoverage;
  expect(controllaFornitura(item,[ordine],"m²",20)).toMatchObject({disponibile:"3",ordinato:"5"});
  expect(()=>controllaFornitura(item,[ordine],"kg",20)).toThrow();
  expect(()=>controllaFornitura(item,[ordine,ordine],"m²",20)).toThrow();
  expect(()=>controllaFornitura(item,[ordine],"m²",10)).toThrow();
});

it("collega finestre e porte LiDAR, esclude aperture ambigue e sovrapposte",()=>{
  const superficie=(x:number,y:number,w:number,h:number)=>({dimensions:[w,h,0],transform:[0,0,1,0,0,1,0,0,-1,0,0,0,1,y,x,1]});
  const muro={identifier:"p",...superficie(2,1.35,4,2.7)};
  const finestra={parentIdentifier:"p",...superficie(3,1.5,1,1.2)};
  const porta=superficie(1,1,0.8,2);
  const dati={walls:[muro],windows:[finestra],doors:[porta]};
  const p=importaModello("p.json",JSON.stringify(dati)).livelli[0];
  expect(p.riscontroScala?.stato).toBe("da_verificare");
  expect(p.fatto.aperture.map(a=>[a.tipo,a.offset,a.davanzale])).toEqual([["finestra",250,90],["porta",60,0]]);
  expect(()=>importaModello("p.json",JSON.stringify({...dati,walls:[muro,{...muro,identifier:"b"}]}))).toThrow(/univoca/);
  expect(()=>importaModello("p.json",JSON.stringify({...dati,openings:[porta]}))).toThrow();
});

it("unisce le annotazioni indipendenti e blocca modifica contro cancellazione",()=>{
  const base=nuovaPlanimetria();
  base.livelli[0].fatto.testi.push({id:"a",posizione:{x:1,y:2},testo:"A"});
  const x=structuredClone(base),y=structuredClone(base);
  x.livelli[0].fatto.testi[0].testo="Locale A";
  y.livelli[0].fatto.testi.push({id:"b",posizione:{x:1,y:3},testo:"B"});
  expect(unisciPiani(base,x,y).livelli[0].fatto.testi.map(t=>t.testo)).toEqual(["Locale A","B"]);
  y.livelli[0].fatto.testi.shift();
  expect(()=>unisciPiani(base,x,y)).toThrow(/sovrapposte/);
});

it("scambia strutture ruotate, falde e percorsi separati dalle stanze",async()=>{
  const d=JSON.parse(readFileSync("shared/planimetrie/esempi/bilocale.json","utf8")) as Planimetria;
  const l=d.livelli[0];
  l.tetto={tipo:"due_falde",pendenza:30,sporto:20};
  l.fatto.elementi=["trave","pilastro","solaio"].map((tipo,i)=>({tipo,id:"a"+i,posizione:{x:50+i*50,y:15},rotazione:30,larghezza:35,profondita:20,altezza:50,quotaDaPavimento:70,origine:"rilevata"}));
  l.fatto.tracciatiImpianti=[{linea:"elettrica",daId:"a0",aId:"a1",vertici:[]}];
  const m=modelloScambio(d,"fatto");
  const file=await ifcModello(m,"a","Casa");
  expect(file).toContain("IFCROOF(");
  expect(file).toContain("IFCANNOTATION(");
  const el=importaModello("casa.ifc",file).livelli[0].fatto.elementi;
  expect(el.map(e=>e.tipo)).toEqual(["trave","pilastro","solaio"]);
  expect(el[0].rotazione).toBeCloseTo(30,2);
  expect(el[0].quotaDaPavimento).toBe(70);
  const dxf=dxfModello(m);
  expect(dxf).toContain("_RETE_ELETTRICA");
  expect(importaModello("casa.dxf",dxf).livelli[0].fatto.locali).toHaveLength(m[0].locali.length);
});

import { verificaArchivio } from "@/lib/planimetrie/verificaArchivio";
it("riconosce differenze di misura e unità senza modificare lo storico",()=>{
  const q={chiave:"c",descrizione:"Cavo",valore:7,unita:"ml",origine:"stimata",ambito:"fatto"} as const;
  expect(verificaArchivio({c:q},{c:q})).toHaveLength(0);
  expect(verificaArchivio({c:q},{c:{...q,valore:0}})).toHaveLength(1);
  expect(verificaArchivio({c:q},{c:{...q,unita:"mq"}})).toHaveLength(1);
  expect(verificaArchivio({c:q},{})).toHaveLength(1);
  expect(q.valore).toBe(7);
});

it("unisce due spostamenti di oggetti distinti della stessa variante e protegge le reti condivise",()=>{
  const base=nuovaPlanimetria();
  const v={...statoVuoto(),id:"A",nome:"Variante"};
  base.livelli[0].proposte=[v];
  v.elementi=["a","b"].map((id,i)=>({id,tipo:"presa",posizione:{x:50+i*100,y:50},rotazione:0,larghezza:10,profondita:10,origine:"rilevata"}));
  const l=structuredClone(base),r=structuredClone(base);
  l.livelli[0].proposte[0].elementi[0].posizione.x=30;
  r.livelli[0].proposte[0].elementi[1].posizione.x=170;
  expect(unisciPiani(base,l,r).livelli[0].proposte[0].elementi.map(e=>e.posizione.x)).toEqual([30,170]);
  for(const d of [base,l,r])d.livelli[0].proposte[0].tracciatiImpianti=[{linea:"elettrica",daId:"a",aId:"b",vertici:[]}];
  expect(()=>unisciPiani(base,l,r)).toThrow(/sovrapposte/);
});

it("ricostruisce un pavimento RoomPlan e tiene l'altezza stimata",()=>{
  const w={dimensions:[4,2.7,0],transform:[1,0,0,0,0,1,0,0,0,0,1,0,2,1.35,0,1]};
  const dati={walls:[w],pavimentiEic:[[[0,0],[4,0],[4,3],[0,3],[0,0]]]};
  const piano=importaModello("p.json",JSON.stringify(dati)).livelli[0];
  expect(piano.fatto.locali[0]).toMatchObject({altezza:270,origineMisure:{altezza:"stimata"}});
  expect(piano.fatto.locali[0].contorno).toHaveLength(4);
  expect(piano.riscontroScala?.stato).toBe("da_verificare");
  expect(()=>importaModello("p.json",JSON.stringify({...dati,pavimentiEic:[[[0,0],[1,1],[2,2]]]}))).toThrow();
});
it("unisce modifiche distinte dello stesso testo e muri indipendenti",()=>{
  const b=nuovaPlanimetria();
  const piano=b.livelli[0].fatto;
  piano.testi=[{id:"t",testo:"A",posizione:{x:0,y:0}}];
  for(const x of [0,400])piano.muri.push({id:"m"+x,p1:{x,y:0},p2:{x,y:300},tipo:"tramezzo",spessore:10,altezza:270,origine:"da_documento",stato:"esistente"});
  const a=structuredClone(b),c=structuredClone(b);
  a.livelli[0].fatto.testi[0].testo="B";
  c.livelli[0].fatto.testi[0].posizione.x=100;
  a.livelli[0].fatto.muri[0].spessore=12;
  c.livelli[0].fatto.muri[1].altezza=300;
  const esito=unisciPiani(b,a,c).livelli[0].fatto;
  expect(esito.testi[0]).toMatchObject({testo:"B",posizione:{x:100}});
  expect(esito.muri.map(m=>m.altezza*m.spessore)).toEqual([3240,3000]);
  c.livelli[0].fatto.muri[1].p1={x:0,y:0};
  expect(()=>unisciPiani(b,a,c)).toThrow(/sovrapposte/);
});
it("legge profili IFC rettangolari in millimetri e scrive quantità nette",async()=>{
  const doc=nuovaPlanimetria();
  doc.livelli[0].fatto.muri=[{id:"m",p1:{x:0,y:0},p2:{x:400,y:0},spessore:10,altezza:270,tipo:"tramezzo",stato:"esistente",origine:"da_documento"}];
  const file=await ifcModello(modelloScambio(doc,"fatto"),"prova","Prova");
  expect(file).toContain("Qto_WallBaseQuantities");
  expect(file).toContain("IFCQUANTITYVOLUME('NetVolume',$,$,1.080000");
  const mm=file.replace(".LENGTHUNIT.,$",".LENGTHUNIT.,.MILLI.")
    .replace(/IFCARBITRARYCLOSEDPROFILEDEF.*;/,"IFCRECTANGLEPROFILEDEF(.AREA.,$,$,4000.,100.);")
    .replace(/(IFCEXTRUDEDAREASOLID.*),[^,]+;/,"$1,2700.);");
  expect(importaModello("x.ifc",mm).livelli[0].fatto.muri[0]).toMatchObject({altezza:270,spessore:10,p1:{x:-200},p2:{x:200}});
});
