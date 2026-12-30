import { Arc, Insert, Line, LwPolyline, MText, TextEntity, XYZ, type Entity } from "@node-projects/acad-ts";

// Espansione limitata dei blocchi piani. Le curve diventano corde solo su richiesta.
export function espandiDwg(entita:Iterable<Entity>,scala:number,avanzato:boolean){
  type Voce={layer:string;entita:Line|LwPolyline|TextEntity};
  const voci:Voce[]=[];
  let letti=0,esclusi=0,archi=0,blocchi=0;
  function visita(e:Entity,trasforma:(p:XYZ)=>XYZ,angolo:number,fattore:number,livello:number){
    if(++letti>20000||livello>8)throw new Error("DWG troppo complesso.");
    const layer=livello?"0":e.layer.name;
    function aggiungi(entita:Voce["entita"]){
      if(voci.length>=20000)throw new Error("Troppe entità nel DWG.");
      voci.push({layer,entita});
    }
    if(e instanceof Line){
      aggiungi(livello?new Line(trasforma(e.startPoint),trasforma(e.endPoint)):e);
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
      for(const figlio of e.block.entities)visita(figlio,converti,angolo+e.rotation,fattore*e.xScale,livello+1);
      for(const attributo of e.attributes)visita(attributo,trasforma,angolo,fattore,livello+1);
    }else if(avanzato && e instanceof Arc && e.normal.z===1 && e.radius>0){
      const giro=2*Math.PI;
      const ampiezza=((e.endAngle-e.startAngle)%giro+giro)%giro;
      const passo=Math.min(Math.PI/12,2*Math.acos(Math.max(-1,1-0.5/(e.radius*scala*fattore))));
      const n=Math.ceil(ampiezza/passo);
      if(!Number.isFinite(n)||n<1||n>250){esclusi++;return;}
      const punto=(i:number)=>{
        const a=e.startAngle+ampiezza*i/n;
        return trasforma(new XYZ(e.center.x+e.radius*Math.cos(a),e.center.y+e.radius*Math.sin(a),e.center.z));
      };
      for(let i=0;i<n;i++)aggiungi(new Line(punto(i),punto(i+1)));
      archi++;
    }else esclusi++;
  }
  for(const e of entita)visita(e,p=>p,0,1,0);
  return {voci,esclusi,archi,blocchi};
}
