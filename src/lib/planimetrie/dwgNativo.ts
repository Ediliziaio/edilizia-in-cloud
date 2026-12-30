import { espandiDwg } from "./entitaDwg";
import { ACadVersion, Arc, Circle, CadDocument, DwgReader, DwgWriter, Layer, TextEntity, Line, LwPolyline, XYZ } from "@node-projects/acad-ts";
import { nuovaPlanimetria, statoVuoto, validaPlanimetria, type Livello, type Punto } from "../../../shared/planimetrie/modello";
import type { modelloScambio } from "./scambio3d";

const cm=(n:number)=>Math.round(n*1000)/1000;
const distanza=(a:Punto,b:Punto)=>Math.hypot(a.x-b.x,a.y-b.y);
const errore=()=>new Error("DWG non compatibile. Controlla unità, layer e geometria.");
const tipi=["porta","finestra","portafinestra","varco"] as const;

export function scriviDwg(livelli:ReturnType<typeof modelloScambio>){
  const doc=new CadDocument();
  doc.header.version=ACadVersion.AC1015;
  doc.header.insUnits=6;
  let numero=0;
  function aggiungi(nome:string,e:Line|LwPolyline|TextEntity|Circle){
    const l=new Layer();
    l.name=nome;
    doc.layers.add(l);
    e.layer=l;
    doc.modelSpace.entities.add(e);
    numero++;
  }
  livelli.forEach((l,i)=>{
    const pref="EIC_"+i+"_";
    const xyz=(p:Punto)=>new XYZ(p.x/100,p.y/100,l.quota/100);
    const conCurva=new Set<string>();
    const assi=new Map(l.muri.map(r=>[r.m.id,r]));
    for(const [k,c] of (l.curveCad??[]).entries()){
      const partenza=assi.get(c.muri[0])?.m;
      if(!partenza||new Set(c.muri).size!==c.muri.length)continue;
      const atteso=(i:number)=>{
        const a=c.inizio+c.ampiezza*i/c.muri.length;
        return {x:c.centro.x+c.raggio*Math.cos(a),y:c.centro.y+c.raggio*Math.sin(a)};
      };
      if(!c.muri.every((id,i)=>{
        const r=assi.get(id);
        return r && !conCurva.has(id) && !r.vani.length && r.m.tipo===partenza.tipo && r.m.spessore===partenza.spessore &&
          r.m.altezza===partenza.altezza && distanza(r.m.p1,atteso(i))<0.001 && distanza(r.m.p2,atteso(i+1))<0.001;
      }))continue;
      const a=((c.inizio%(2*Math.PI))+2*Math.PI)%(2*Math.PI);
      const entita=c.ampiezza===2*Math.PI?new Circle(xyz(c.centro),c.raggio/100):
        new Arc(xyz(c.centro),c.raggio/100,a,(a+c.ampiezza)%(2*Math.PI));
      aggiungi(pref+["C",k,partenza.tipo,partenza.spessore,partenza.altezza].join("_"),entita);
      c.muri.forEach(id=>conCurva.add(id));
    }
    l.muri.forEach(({m,lunghezza,vani},j)=>{
      if(conCurva.has(m.id))return;
      aggiungi(pref+["M",j,m.tipo,m.spessore,m.altezza].join("_"),new Line(xyz(m.p1),xyz(m.p2)));
      const punto=(x:number)=>xyz({x:m.p1.x+(m.p2.x-m.p1.x)*x/lunghezza,y:m.p1.y+(m.p2.y-m.p1.y)*x/lunghezza});
      vani.forEach((a,k)=>aggiungi(pref+["A",j,k,a.tipo,a.davanzale,a.altezza].join("_"),
        new Line(punto(a.offset),punto(a.offset+a.larghezza))));
    });
    l.testi.forEach((v,j)=>{
      const t=new TextEntity(v.testo);
      t.insertPoint=xyz(v.posizione);
      t.height=0.15;
      t.rotation=(v.rotazione??0)*Math.PI/180;
      aggiungi(pref+"T_"+j,t);
    });
    l.locali.forEach((r,j)=>{
      const pol=new LwPolyline(r.contorno.map(xyz));
      pol.isClosed=true;
      pol.elevation=l.quota/100;
      aggiungi(pref+["L",j,r.altezza].join("_"),pol);
    });
  });
  if(!numero)throw errore();
  const bytes=DwgWriter.writeToBuffer(doc).slice();
  const verifica=leggiDwg(bytes.buffer,100,"Verifica");
  const riletti=verifica.documento.livelli;
  if(verifica.esclusi || riletti.length!==livelli.length || livelli.some((l,i)=>{
    const f=riletti[i].fatto;
    return l.testi.length!==f.testi.length || l.testi.some((t,j)=>t.testo!==f.testi[j].testo||
      distanza(t.posizione,f.testi[j].posizione)>0.01) || l.muri.length!==f.muri.length || l.locali.length!==f.locali.length ||
      l.muri.reduce((s,m)=>s+m.vani.length,0)!==f.aperture.length ||
      l.locali.some((r,j)=>r.contorno.length!==f.locali[j].contorno.length ||
        r.contorno.some((p,k)=>distanza(p,f.locali[j].contorno[k])>0.01));
  }))throw errore();
  return bytes.buffer;
}

export function leggiDwg(buffer:ArrayBuffer,fattore:number,nome:string,avanzato=false,layerScelto?:string){
  if(buffer.byteLength>5*1024*1024 || !/^AC10\d{2}/.test(new TextDecoder().decode(buffer.slice(0,6))))throw errore();
  const doc=DwgReader.readFromStream(buffer);
  const scala=new Map([[4,0.1],[5,1],[6,100],[1,2.54],[2,30.48]]).get(doc.header.insUnits)??fattore;
  if(!Number.isFinite(scala)||scala<=0)throw errore();
  const punto=(p:Punto)=>({x:cm(p.x*scala),y:cm(p.y*scala)});
  const documento=nuovaPlanimetria(nome.replace(/\.dwg$/i,"").slice(0,80));
  const piani=new Map<string,Livello>();
  const lettura=espandiDwg(doc.modelSpace.entities,scala,avanzato,layerScelto);
  let esclusi=lettura.esclusi,n=0;
  const vani:{p:Livello;linea:Line;campi:string[]}[]=[];
  for(const {entita:e,layer,curva} of lettura.voci){
    if(++n>20000)throw errore();
    const campi=/^EIC_\d+_[MALTC]_/.test(layer)?layer.split("_"):[];
    const muro=e instanceof Line && Math.abs(e.startPoint.z-e.endPoint.z)<0.00001;
    const locale=e instanceof LwPolyline && e.isClosed && e.vertices.length>=3 && e.vertices.length<=500 &&
      e.vertices.every(v=>!v.bulge) && e.normal.z===1;
    if(!muro&&!locale&&!(e instanceof TextEntity)){esclusi++;continue;}
    const z=cm((e instanceof Line?e.startPoint.z:e instanceof TextEntity?e.insertPoint.z:e.elevation)*scala);
    const key=campi[1]??"esterno"+z;
    let p=piani.get(key);
    if(!p){
      p={id:"p"+piani.size,nome:"Piano "+(piani.size+1),quota:z,fatto:statoVuoto(),proposte:[],riscontroScala:{stato:"da_verificare"}};
      piani.set(key,p);
    }
    if(p.quota!==z)throw errore();
    if(e instanceof TextEntity){
      p.fatto.testi.push({id:"t"+n,testo:e.value,posizione:punto(e.insertPoint),rotazione:cm(e.rotation*180/Math.PI)});
    }else if(muro){
      if(campi[2]==="A"){vani.push({p,linea:e,campi});continue;}
      const tipo=campi[4];
      const id=p.id+"m"+(curva?"c"+n:campi[3]??"x"+n);
      if(curva){
        if(!curva.muri.length)(p.curveCad??=[]).push(curva);
        curva.muri.push(id);
      }
      p.fatto.muri.push({id,p1:punto(e.startPoint),p2:punto(e.endPoint),
        tipo:tipo==="esterno"||tipo==="portante"?tipo:"tramezzo",spessore:Number(campi[5]??10),altezza:Number(campi[6]??270),
        origine:campi.length?"da_documento":"stimata",stato:"esistente"});
    }else if(locale){
      p.fatto.locali.push({id:"l"+n,nome:"Locale "+(p.fatto.locali.length+1),destinazione:"altro",
        contorno:e.vertices.map(v=>punto(v.location)),altezza:Number(campi[4]??270),origine:"da_documento",finiture:{}});
    }
  }
  for(const {p,linea,campi} of vani){
    const m=p.fatto.muri.find(m=>m.id===p.id+"m"+campi[3]);
    const tipo=tipi.find(t=>t===campi[5]);
    if(!m||!tipo)throw errore();
    const a=punto(linea.startPoint),b=punto(linea.endPoint);
    const offset=distanza(m.p1,a),larghezza=distanza(a,b);
    if(Math.abs(offset+larghezza+distanza(b,m.p2)-distanza(m.p1,m.p2))>0.01)throw errore();
    p.fatto.aperture.push({id:p.id+"a"+p.fatto.aperture.length,muroId:m.id,tipo,offset:cm(offset),larghezza:cm(larghezza),
      davanzale:Number(campi[6]),altezza:Number(campi[7]),manovra:"nessuna",origine:"da_documento",stato:"esistente"});
  }
  documento.livelli=[...piani.values()];
  const esito=validaPlanimetria(documento);
  if(![...piani.values()].some(p=>p.fatto.muri.length||p.fatto.locali.length)||!esito.ok)throw errore();
  return {documento:esito.planimetria,esclusi,scala,blocchi:lettura.blocchi,archi:lettura.archi,layers:lettura.layers};
}
