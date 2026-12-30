import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {leggiDwg,scriviDwg} from "@/lib/planimetrie/dwgNativo";
import {modelloScambio} from "@/lib/planimetrie/scambio3d";
for(const nome of ["bilocale","trilocale"])it("DWG binario conserva geometria e aperture del "+nome,()=>{
  const d=JSON.parse(readFileSync("shared/planimetrie/esempi/"+nome+".json","utf8"));
  const m=modelloScambio(d,"fatto");
  const file=scriviDwg(m);
  expect(new TextDecoder().decode(file.slice(0,6))).toBe("AC1015");
  const {documento,esclusi}=leggiDwg(file,1,nome);
  expect(esclusi).toBe(0);
  const p=documento.livelli[0].fatto;
  expect(p.muri.map(x=>[x.p1,x.p2,x.spessore])).toEqual(m[0].muri.map(({m})=>[m.p1,m.p2,m.spessore]));
  expect(p.aperture.map(a=>[a.offset,a.larghezza])).toEqual(m[0].muri.flatMap(v=>v.vani.map(a=>[a.offset,a.larghezza])));
});
it("rifiuta un falso DWG",()=>expect(()=>leggiDwg(new ArrayBuffer(16),1,"falso")).toThrow());

import {Arc,BlockRecord,Insert,Line,TextEntity,XYZ} from "@node-projects/acad-ts";
import {espandiDwg} from "@/lib/planimetrie/entitaDwg";
it("espande un blocco ruotato con arco e testo solo su richiesta",()=>{
  const blocco=new BlockRecord("Sezione");
  blocco.entities.add(new Line(new XYZ(0,0,0),new XYZ(1,0,0)));
  blocco.entities.add(new Arc(new XYZ(0,0,0),1,0,Math.PI/2));
  blocco.entities.add(new TextEntity("Porta"));
  const inserto=new Insert(blocco);
  inserto.rotation=Math.PI/2;
  inserto.insertPoint=new XYZ(4,5,0);
  expect(espandiDwg([inserto],100,false).esclusi).toBe(1);
  const dati=espandiDwg([inserto],100,true);
  expect(dati).toMatchObject({blocchi:1,archi:1,esclusi:0});
  expect(dati.voci[0].entita).toMatchObject({endPoint:{x:4,y:6}});
  expect(dati.voci.at(-1)?.entita).toMatchObject({value:"Porta",rotation:Math.PI/2});
  expect(dati.voci.length).toBeGreaterThan(7);
});
