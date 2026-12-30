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
