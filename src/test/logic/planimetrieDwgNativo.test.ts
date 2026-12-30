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
