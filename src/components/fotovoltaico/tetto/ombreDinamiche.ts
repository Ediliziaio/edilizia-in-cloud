import {Ray,Vector3} from "three";
import {triangoliFaccia,type EdificioReale,type P3} from "./tettoReale";
// Coordinate locali est, nord, alto. Approssimazione solare, orario civile italiano.
export function soleItalia(data:string,minuti:number,lat:number,lng:number){
 const giorno=Date.parse(data+"T00:00:00Z");
 const utc=new Date(giorno+minuti*60000);
 const oraRoma=Number(new Intl.DateTimeFormat("it-IT",{timeZone:"Europe/Rome",hour:"2-digit",hourCycle:"h23"}).format(utc));
 const offset=(oraRoma-utc.getUTCHours()+24)%24;
 const n=1+(giorno-Date.UTC(utc.getUTCFullYear(),0,1))/86400000;
 const rad=Math.PI/180,b=2*Math.PI*(n-81)/364;
 const eq=9.87*Math.sin(2*b)-7.53*Math.cos(b)-1.5*Math.sin(b);
 const h=(minuti-offset*60+4*lng+eq-720)*rad/4;
 const d=23.45*rad*Math.sin(2*Math.PI*(284+n)/365),l=lat*rad;
 return new Vector3(-Math.cos(d)*Math.sin(h),Math.cos(l)*Math.sin(d)-Math.sin(l)*Math.cos(d)*Math.cos(h),Math.sin(l)*Math.sin(d)+Math.cos(l)*Math.cos(d)*Math.cos(h)).normalize();
}
const vec=(p:P3)=>new Vector3(p.x,p.y,p.z);
type Sagoma={vertici:P3[]};
export function calcolaOmbre(edificio:EdificioReale,moduli:Sagoma[],ostacoli:(Sagoma&{altezza:number})[],sole:Vector3){
 if(sole.z<=0)return null;
 const triangoli:{a:Vector3;b:Vector3;c:Vector3;id:number}[]=[];
 const quad=(p:Vector3[],id=-1)=>{for(const i of [1,2])triangoli.push({a:p[0],b:p[i],c:p[i+1],id})};
 for(const f of edificio.facce){
 const v=triangoliFaccia(f).map(vec);
 for(let i=0;i<v.length;i+=3)triangoli.push({a:v[i],b:v[i+1],c:v[i+2],id:-1});
 }
 moduli.forEach((m,i)=>quad(m.vertici.map(vec),i));
 for(const o of ostacoli){
 if(!(o.altezza>0))continue;
 const base=o.vertici.map(vec),alto=base.map(p=>p.clone().add(new Vector3(0,0,o.altezza)));
 quad(alto);
 for(let i=0;i<4;i++){const j=(i+1)%4;quad([base[i],base[j],alto[j],alto[i]])}
 }
 const ray=new Ray(new Vector3(),sole),hit=new Vector3();
 return moduli.map((m,id)=>{
 const [a,b,,d]=m.vertici.map(vec),u=b.sub(a),v=d.sub(a);
 const normale=u.clone().cross(v);if(normale.z<0)normale.negate();
 if(normale.dot(sole)<=0)return 100;
 const passi=moduli.length>100?4:10;
 let ombra=0;
 for(let i=0;i<passi;i++)for(let j=0;j<passi;j++){
 ray.origin.copy(a).addScaledVector(u,(i+.5)/passi).addScaledVector(v,(j+.5)/passi).addScaledVector(sole,.001);
 if(triangoli.some(t=>t.id!==id&&ray.intersectTriangle(t.a,t.b,t.c,false,hit)))ombra++;
 }
 return Math.round(100*ombra/(passi*passi));
 });
}
