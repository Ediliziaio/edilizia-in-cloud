import {expect,it} from "vitest";
import {ACadVersion,Arc,CadDocument,Circle,DwgReader,DwgWriter,Layer,Line,LwPolyline,XYZ} from "@node-projects/acad-ts";
import {leggiDwg,scriviDwg} from "@/lib/planimetrie/dwgNativo";
import {espandiDwg} from "@/lib/planimetrie/entitaDwg";
import {modelloScambio} from "@/lib/planimetrie/scambio3d";
import {importaModello,qualitaRilievo} from "@/lib/planimetrie/importaModello";
import {confrontoMisure} from "@/lib/planimetrie/storicoMisure";

function campione(){
  const doc=new CadDocument();
  doc.header.version=ACadVersion.AC1015;
  doc.header.insUnits=6;
  const layer=new Layer();
  layer.name="ARCHITETTURA";
  doc.layers.add(layer);
  const a=new Arc(new XYZ(1,2,0),2,Math.PI*1.5,Math.PI/2);
  a.layer=layer;
  doc.modelSpace.entities.add(a);
  doc.modelSpace.entities.add(new Circle(new XYZ(6,0,0),1));
  return DwgWriter.writeToBuffer(doc).slice().buffer;
}
it("conserva ARC e CIRCLE binari e converte solo la curva modificata in linee",()=>{
  const {documento:d}=leggiDwg(campione(),1,"curve",true);
  const l=d.livelli[0];
  expect(l.curveCad).toHaveLength(2);
  expect(l.curveCad?.[0].raggio).toBe(200);
  delete l.riscontroScala;
  const rileggi=()=>Array.from(DwgReader.readFromStream(scriviDwg(modelloScambio(d,"fatto"))).modelSpace.entities);
  const originali=rileggi();
  expect(originali).toHaveLength(2);
  expect(originali[0]).toBeInstanceOf(Arc);
  expect(originali[1].objectName).toBe("CIRCLE");
  l.fatto.muri[0].p1.x+=1;
  const modificati=rileggi();
  expect(modificati.some(e=>e instanceof Line)).toBe(true);
  expect(modificati.some(e=>e instanceof Arc)).toBe(false);
  expect(modificati.some(e=>e.objectName==="CIRCLE")).toBe(true);
});
it("filtra un layer e discretizza entrambe le direzioni delle polilinee curve",()=>{
  const r=leggiDwg(campione(),1,"curve",true,"ARCHITETTURA");
  expect(r.documento.livelli[0].curveCad).toHaveLength(1);
  expect(r.esclusi).toBe(1);
  for(const segno of [-1,1]){
    const p=new LwPolyline([new XYZ(0,0,0),new XYZ(2,0,0)]);
    p.vertices[0].bulge=segno;
    const espanse=espandiDwg([p],100,true);
    const linee=espanse.voci.map(v=>v.entita as Line);
    expect(linee.length).toBeGreaterThan(10);
    expect(linee.at(-1)?.endPoint.x).toBe(2);
    expect(linee[0].endPoint.y*segno).toBeLessThan(0);
  }
});
it("non sottrae unità incompatibili e distingue misure mancanti e nulle",()=>{
  const m={valore:5,unita:"mq",origine:"rilevata"};
  const r=confrontoMisure({a:m,b:m,c:m,d:m},{a:{...m,valore:0},b:{...m,unita:"ml"},d:{...m,origine:"stimata"},e:m});
  expect(r.map(v=>v.stato)).toEqual(["Variata","Unità cambiata","Rimossa","Origine cambiata","Aggiunta"]);
  expect(r.map(v=>v.delta)).toEqual([-5,null,null,0,null]);
  expect(()=>confrontoMisure(null,{a:m})).toThrow();
});
it("evidenzia pareti RoomPlan poco affidabili e conserva due pavimenti distinti",()=>{
  const w={confidence:"low",dimensions:[4,2.7,0],transform:[1,0,0,0,0,1,0,0,0,0,1,0,2,1.35,0,1]};
  const s=JSON.stringify({walls:[w],stanzeEic:2,pavimentiEic:[[[0,0],[4,0],[4,3],[0,3]],[[4,0],[8,0],[8,3],[4,3]]]});
  expect(qualitaRilievo(s)).toMatchObject({stanze:2,basse:1});
  const p=importaModello("p.json",s).livelli[0];
  expect(p.fatto.locali).toHaveLength(2);
  expect(p.fatto.muri[0].origine).toBe("stimata");
  expect(p.riscontroScala?.stato).toBe("da_verificare");
});
