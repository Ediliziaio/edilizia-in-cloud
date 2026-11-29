/** Proiezioni delle porzioni nette: stessa geometria del computo, senza spessori di catalogo. */
import { misuraSuperficiFiniture, puntoSuFacciaFinitura, ritagliaRegioniFinitura, campioneSuperficieFinitura, type SuperficieFinituraProgetto, type StratoFinitura } from "../../../shared/planimetrie/superficiFiniture.ts";
import type { Muro, Punto, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import type { Primitiva } from "./prospetti";
interface P3 extends Punto { z: number }
interface Riferimento { asse: Punto; sguardo: Punto }
const EPS=1e-7;
const dot=(a:Punto,b:Punto)=>a.x*b.x+a.y*b.y;
const colore=(v:string|undefined)=>v&&/^#[0-9a-f]{6}$/i.test(v)?v:undefined;
const area=(p:Punto[])=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a.x*b.y-b.x*a.y;},0))/2;
function dentro(p:Punto,poligono:Punto[]):boolean {
  let si=false;
  for(let i=0,j=poligono.length-1;i<poligono.length;j=i++) {
    const a=poligono[i],b=poligono[j];
    if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)si=!si;
  }
  return si;
}
function punto(s:SuperficieFinituraProgetto,muro:Muro|undefined,p:Punto,profondita:number):P3 {
  if(s.tipo==="parete"&&muro)return{...puntoSuFacciaFinitura(muro,s.faccia,p.x,profondita),z:p.y};
  if(s.tipo==="parete")throw new Error("Parete della finitura non disponibile.");
  return {...p,z:s.quotaCm+(s.tipo==="soffitto"?-profondita:profondita)};
}
function inviluppo(punti:Punto[]):Punto[] {
  const p=[...punti].sort((a,b)=>a.x-b.x||a.y-b.y).filter((p,i,a)=>!i||Math.hypot(p.x-a[i-1].x,p.y-a[i-1].y)>EPS);
  if(p.length<3)return p;
  const cross=(a:Punto,b:Punto,c:Punto)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const catena=(ps:Punto[])=>{const out:Punto[]=[];for(const q of ps){while(out.length>1&&cross(out[out.length-2],out[out.length-1],q)<=EPS)out.pop();out.push(q);}return out;};
  const a=catena(p),b=catena([...p].reverse());return [...a.slice(0,-1),...b.slice(0,-1)];
}
function intersecaFaccia(vertici:P3[],origine:Punto,r:Riferimento):Punto[] {
  const punti:Punto[]=[];
  const coordinata=(p:Punto)=>dot({x:p.x-origine.x,y:p.y-origine.y},r.sguardo);
  vertici.forEach((a,i)=>{
    const b=vertici[(i+1)%vertici.length],ca=coordinata(a),cb=coordinata(b);
    if(Math.abs(ca)<EPS)punti.push({x:dot(a,r.asse),y:a.z});
    if(ca*cb<0){const t=ca/(ca-cb),q={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};punti.push({x:dot(q,r.asse),y:a.z+(b.z-a.z)*t});}
  });
  return punti;
}
function profilo(punti:Punto[],s:SuperficieFinituraProgetto,stratoId?:string):Primitiva[] {
  if(punti.length<2)return[];
  const ordinati=[...punti].sort((a,b)=>a.x-b.x||a.y-b.y),a=ordinati[0],b=ordinati[ordinati.length-1];
  if(Math.hypot(a.x-b.x,a.y-b.y)<EPS)return[];
  return[{tipo:"linea",a:{u:a.x,z:a.y},b:{u:b.x,z:b.y},stile:"profilo_finitura",superficieId:s.id,stratoId}];
}
/** Taglio dei prismi realmente definiti. Il primo strato senza spessore interrompe gli offset successivi. */
export function finitureInSezione(stato:StatoPianta,origine:Punto,r:Riferimento):Primitiva[] {
  const superfici=stato.superficiFiniture??[],misure=misuraSuperficiFiniture(superfici,stato),out:Primitiva[]=[];
  superfici.forEach((s,k)=>{
    const muro=s.tipo==="parete"?stato.muri.find(m=>m.id===s.muroId&&m.stato!=="da_demolire"):undefined;
    if(s.tipo==="parete"&&!muro)return;
    const regioni=misure[k].regioni;let offset=0;
    const strati:Array<Partial<Pick<StratoFinitura,"id"|"spessoreCm"|"colore">>>=s.strati.length?s.strati:[{id:undefined,spessoreCm:undefined,colore:undefined}];
    for(const strato of strati){
      const sp=strato.spessoreCm;
      for(const reg of regioni){
        const base=reg.map(p=>punto(s,muro,p,offset));
        if(sp===undefined){
          const intersezione=inviluppo(intersecaFaccia(base,origine,r));
          if(intersezione.length>=3&&area(intersezione)>EPS)out.push({tipo:"poligono",punti:intersezione.map(p=>({u:p.x,z:p.y})),stile:"finitura",colore:colore(s.colore),superficieId:s.id,stratoId:strato.id});
          else out.push(...profilo(intersezione,s,strato.id));
          continue;
        }
        const cima=reg.map(p=>punto(s,muro,p,offset+sp));
        const facce=[base,cima,...base.map((a,i)=>[a,base[(i+1)%base.length],cima[(i+1)%base.length],cima[i]])];
        const taglio=inviluppo(facce.flatMap(f=>intersecaFaccia(f,origine,r)));
        if(taglio.length>=3&&area(taglio)>EPS)out.push({tipo:"poligono",punti:taglio.map(p=>({u:p.x,z:p.y})),stile:"strato_finitura",colore:colore(strato.colore??(strato===s.strati.at(-1)?s.colore??campioneSuperficieFinitura(s)?.colore:undefined)),superficieId:s.id,stratoId:strato.id});
        else out.push(...profilo(taglio,s,strato.id));
      }
      if(sp===undefined)break;
      offset+=sp;
    }
  });return out;
}
interface Ostacolo { lo:number;hi:number;z:number;prof:(u:number)=>number }
/** Ogni lato anteriore dell'ingombro muro è una retta di profondità nel suo intervallo proiettato. */
function ostacoliMuro(m:Muro,r:Riferimento):Ostacolo[] {
  const l=Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y);if(l<EPS)return[];
  const nx=-(m.p2.y-m.p1.y)/l*m.spessore/2,ny=(m.p2.x-m.p1.x)/l*m.spessore/2;
  const pts=[{x:m.p1.x+nx,y:m.p1.y+ny},{x:m.p2.x+nx,y:m.p2.y+ny},{x:m.p2.x-nx,y:m.p2.y-ny},{x:m.p1.x-nx,y:m.p1.y-ny}];
  const edges=pts.map((a,i)=>{const b=pts[(i+1)%pts.length],ua=dot(a,r.asse),ub=dot(b,r.asse);return{lo:Math.min(ua,ub),hi:Math.max(ua,ub),prof:(u:number)=>dot(a,r.sguardo)+(dot(b,r.sguardo)-dot(a,r.sguardo))*(u-ua)/(ub-ua)};}).filter(e=>e.hi-e.lo>EPS);
  return edges.filter(e=>{const u=(e.lo+e.hi)/2;return !edges.some(q=>u>q.lo-EPS&&u<q.hi+EPS&&q.prof(u)<e.prof(u)-EPS);}).map(e=>({...e,z:m.altezza}));
}
function visibili(punti:P3[],r:Riferimento,ostacoli:Ostacolo[]):Punto[][] {
  const proiezione=punti.map(p=>({x:dot(p,r.asse),y:p.z}));if(area(proiezione)<EPS)return[];
  // Le facce verticali hanno una profondità affine in u (indipendente dall'altezza).
  const a=punti[0],b=punti.find(p=>Math.abs(dot(p,r.asse)-dot(a,r.asse))>EPS);if(!b)return[];
  const ua=dot(a,r.asse),ub=dot(b,r.asse),pa=dot(a,r.sguardo),pb=dot(b,r.sguardo);
  const prof=(u:number)=>pa+(pb-pa)*(u-ua)/(ub-ua);
  const min=Math.min(...proiezione.map(p=>p.x)),max=Math.max(...proiezione.map(p=>p.x)),maschere:Punto[][]=[];
  for(const o of ostacoli){
    let lo=Math.max(min,o.lo),hi=Math.min(max,o.hi);if(hi-lo<EPS)continue;
    const dl=prof(lo)-o.prof(lo)-EPS,dh=prof(hi)-o.prof(hi)-EPS;
    if(dl<=0&&dh<=0)continue;
    if(dl*dh<0){const u=lo+(hi-lo)*dl/(dl-dh);if(dl>0)hi=u;else lo=u;}
    maschere.push([{x:lo,y:0},{x:hi,y:0},{x:hi,y:o.z},{x:lo,y:o.z}]);
  }
  return maschere.length?ritagliaRegioniFinitura([proiezione,...maschere],p=>dentro(p,proiezione)&&!maschere.some(m=>dentro(p,m))):[proiezione];
}
/** Rivestimenti della faccia esterna visibile e bordi di pavimentazioni esterne di spessore noto. */
export function finitureInAlzato(stato:StatoPianta,r:Riferimento,muriVisibili:Muro[]):Primitiva[] {
  const superfici=stato.superficiFiniture??[],misure=misuraSuperficiFiniture(superfici,stato),out:Primitiva[]=[];
  superfici.forEach((s,k)=>{
    const muro=s.tipo==="parete"?muriVisibili.find(m=>m.id===s.muroId):undefined;
    if(s.tipo==="parete"){
      if(!muro)return;
      const l=Math.hypot(muro.p2.x-muro.p1.x,muro.p2.y-muro.p1.y)||1,segno=s.faccia==="sinistra"?1:-1;
      const normale={x:-(muro.p2.y-muro.p1.y)/l*segno,y:(muro.p2.x-muro.p1.x)/l*segno};
      if(dot(normale,r.sguardo)>=-EPS)return;
    }else if(s.tipo!=="esterno")return;
    const ostacoli=stato.muri.filter(m=>m.stato!=="da_demolire"&&m.id!==muro?.id).flatMap(m=>ostacoliMuro(m,r));
    const completo=s.strati.length>0&&s.strati.every(v=>v.spessoreCm!==undefined),spessore=completo?s.strati.reduce((q,v)=>q+v.spessoreCm!,0):0;
    const ultimo=s.strati.at(-1),tinta=colore(ultimo?.colore??s.colore??campioneSuperficieFinitura(s)?.colore);
    for(const regione of misure[k].regioni){
      const facce:P3[][]=[];
      if(s.tipo==="parete")facce.push(regione.map(p=>punto(s,muro,p,spessore)));
      else if(spessore>0)regione.forEach((p,i)=>{const q=regione[(i+1)%regione.length];facce.push([punto(s,undefined,p,0),punto(s,undefined,q,0),punto(s,undefined,q,spessore),punto(s,undefined,p,spessore)]);});
      for(const faccia of facce)for(const netta of visibili(faccia,r,ostacoli))out.push({tipo:"poligono",punti:netta.map(p=>({u:p.x,z:p.y})),stile:"finitura",colore:tinta,superficieId:s.id,stratoId:ultimo?.id});
    }
  });return out;
}
