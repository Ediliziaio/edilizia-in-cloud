import type { CurvaCad } from "../../../shared/planimetrie/modello";
import { Arc, Circle, Insert, Line, LwPolyline, MText, TextEntity, XYZ, type Entity } from "@node-projects/acad-ts";

const passoArco=(r:number)=>Math.min(Math.PI/12,2*Math.acos(Math.max(-1,1-0.5/r)));

// Espansione limitata dei blocchi piani. Le curve diventano corde solo su richiesta.
export function espandiDwg(entita:Iterable<Entity>,scala:number,avanzato:boolean,layerScelto?:string){
  type Voce={curva?:CurvaCad;layer:string;entita:Line|LwPolyline|TextEntity};
  const voci:Voce[]=[];
  const layers=new Set<string>();
  let letti=0,esclusi=0,archi=0,blocchi=0;
  function visita(e:Entity,trasforma:(p:XYZ)=>XYZ,angolo:number,fattore:number,livello:number,ereditato="0"){
    if(++letti>20000||livello>8)throw new Error("DWG troppo complesso.");
    const layer=livello && e.layer.name==="0"?ereditato:e.layer.name;
    if(layers.size<256)layers.add(layer);
    if(layerScelto&&layer!==layerScelto&&!(e instanceof Insert)){esclusi++;return;}
    function aggiungi(entita:Voce["entita"],curva?:CurvaCad){
      if(voci.length>=20000)throw new Error("Troppe entità nel DWG.");
      voci.push({layer,entita,curva});
    }
    if(e instanceof Line){
      aggiungi(livello?new Line(trasforma(e.startPoint),trasforma(e.endPoint)):e);
    }else if(e instanceof LwPolyline && e.normal.z===1 && avanzato && (livello||!e.isClosed||e.vertices.some(v=>v.bulge))){
      const vertici=e.vertices;
      if(vertici.length<2||vertici.length>500){esclusi++;return;}
      const punti:XYZ[]=[];
      const limite=e.isClosed?vertici.length:vertici.length-1;
      for(let i=0;i<limite;i++){
        const a=vertici[i],b=vertici[(i+1)%vertici.length];
        const p=a.location,q=b.location;
        const punto=(x:number,y:number)=>trasforma(new XYZ(x,y,e.elevation));
        punti.push(punto(p.x,p.y));
        if(!a.bulge)continue;
        const k=(1-a.bulge*a.bulge)/(4*a.bulge);
        const x=(p.x+q.x)/2-(q.y-p.y)*k,y=(p.y+q.y)/2+(q.x-p.x)*k;
        const r=Math.hypot(p.x-x,p.y-y),inizio=Math.atan2(p.y-y,p.x-x);
        const ampiezza=4*Math.atan(a.bulge);
        const n=Math.ceil(Math.abs(ampiezza)/passoArco(r*fattore*scala));
        if(!Number.isFinite(n)||n<1||n>250||punti.length+n>500){esclusi++;return;}
        for(let j=1;j<n;j++){
          const ang=inizio+ampiezza*j/n;
          punti.push(punto(x+r*Math.cos(ang),y+r*Math.sin(ang)));
        }
        archi++;
      }
      if(e.isClosed){
        if(punti.length>500){esclusi++;return;}
        const pol=new LwPolyline(punti);
        pol.isClosed=true;
        pol.elevation=punti[0].z;
        aggiungi(pol);
      }else{
        const q=vertici[vertici.length-1].location;
        punti.push(trasforma(new XYZ(q.x,q.y,e.elevation)));
        for(let i=1;i<punti.length;i++)aggiungi(new Line(punti[i-1],punti[i]));
      }
    }else if(e instanceof LwPolyline && !livello){
      aggiungi(e);
    }else if((e instanceof TextEntity||e instanceof MText)&&e.normal.z===1){
      const valore=e instanceof MText?e.plainText:e.value;
      if(!valore?.trim()||valore.length>1000){esclusi++;return;}
      const t=new TextEntity(valore);
      t.insertPoint=trasforma(e.insertPoint);
      t.rotation=e.rotation+angolo;
      aggiungi(t);
    }else if(avanzato && e instanceof Insert && e.block && !e.isMultiple && e.normal.z===1 &&
        e.xScale>0 && e.xScale===e.yScale && e.zScale>0){
      const b=e.block.blockEntity.basePoint,o=e.insertPoint;
      const cos=Math.cos(e.rotation)*e.xScale,sin=Math.sin(e.rotation)*e.xScale;
      const converti=(p:XYZ)=>trasforma(new XYZ(o.x+cos*(p.x-b.x)-sin*(p.y-b.y),
        o.y+sin*(p.x-b.x)+cos*(p.y-b.y),o.z+(p.z-b.z)*e.zScale));
      blocchi++;
      for(const figlio of e.block.entities)visita(figlio,converti,angolo+e.rotation,fattore*e.xScale,livello+1,layer);
      for(const attributo of e.attributes)visita(attributo,trasforma,angolo,fattore,livello+1,layer);
    }else if((avanzato||/^EIC_\d+_C_/.test(layer)) && e instanceof Circle && e.normal.z===1 && e.radius>0){
      const giro=2*Math.PI;
      const ampiezza=e instanceof Arc?((e.endAngle-e.startAngle)%giro+giro)%giro:giro;
      const inizio=e instanceof Arc?e.startAngle:0;
      const passo=passoArco(e.radius*scala*fattore);
      const n=Math.ceil(ampiezza/passo);
      if(!Number.isFinite(n)||n<1||n>250){esclusi++;return;}
      const punto=(i:number)=>{
        const a=inizio+ampiezza*i/n;
        return trasforma(new XYZ(e.center.x+e.radius*Math.cos(a),e.center.y+e.radius*Math.sin(a),e.center.z));
      };
      const c=trasforma(e.center);
      const curva:CurvaCad={centro:{x:c.x*scala,y:c.y*scala},raggio:e.radius*scala*fattore,inizio:inizio+angolo,ampiezza,muri:[]};
      for(let i=0;i<n;i++)aggiungi(new Line(punto(i),punto(i+1)),curva);
      archi++;
    }else esclusi++;
  }
  for(const e of entita)visita(e,p=>p,0,1,0);
  return {voci,esclusi,archi,blocchi,layers:[...layers].sort()};
}
