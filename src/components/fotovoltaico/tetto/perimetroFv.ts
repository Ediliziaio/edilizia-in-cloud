import type { MappaFv } from "../../../../supabase/functions/_shared/fvMappa";
import { poligonoValido, type PuntoFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";

type Falde = MappaFv["falde"];
const vicino = (a:PuntoFv,b:PuntoFv) => Math.hypot(a.x-b.x,a.y-b.y)<.0001;

export function ruotaTetto(falde:Falde, gradi:number):Falde {
  const punti=falde.flatMap(f=>f.punti);
  const centro=(k:"x"|"y")=>punti.reduce((s,p)=>s+p[k],0)/punti.length;
  const x=centro("x"), y=centro("y"), t=gradi*Math.PI/180;
  return falde.map<Falde[number]>(f=>({...f, misuraSolar:undefined, azimut:(f.azimut+gradi+360)%360,
    punti:f.punti.map(p=>({x:x+(p.x-x)*Math.cos(t)+(p.y-y)*Math.sin(t),
      y:y-(p.x-x)*Math.sin(t)+(p.y-y)*Math.cos(t)}))}));
}

export function verticiCollegati(falde:Falde,id:string,ps:PuntoFv[]):Falde {
  const prima=falde.find(f=>f.id===id)!;
  const cambi=prima.punti.map((p,i)=>({p,q:ps[i]})).filter(({p,q})=>q&&!vicino(p,q));
  const next = falde.map(f=>{
    const punti=f.id===id?ps:f.punti.map(p=>cambi.find(c=>vicino(c.p,p))?.q??p);
    return punti.some((p,i)=>p!==f.punti[i]) ? {...f,punti,misuraSolar:undefined}:f;
  });
  // Mantieni complanare il colmo quando si modifica una coppia di falde stimate.
  if(next.length===2 && next.every(f=>f.inclinazioneStimata && f.inclinazione>0)
      && Math.abs(Math.abs(next[0].azimut-next[1].azimut)-180)<.001
      && (next[0].dislivelloGronda??0)===(next[1].dislivelloGronda??0)){
    const comuni=next[0].punti.filter(p=>next[1].punti.some(q=>vicino(p,q)));
    if(comuni.length===2){
      const [a,b]=comuni, dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const lati=next.map(f=>f.punti.reduce((max,p)=>{
        const d=((p.x-a.x)*dy-(p.y-a.y)*dx)/len;
        return Math.abs(d)>Math.abs(max)?d:max;
      },0));
      if(lati[0]*lati[1]<0){
        const quota=Math.min(...next.map((f,i)=>Math.abs(lati[i])*Math.tan(f.inclinazione*Math.PI/180)));
        return next.map((f,i)=>({...f,azimut:(Math.atan2(lati[i]*dy,-lati[i]*dx)*180/Math.PI+360)%360,
          inclinazione:Math.atan2(quota,Math.abs(lati[i]))*180/Math.PI}));
      }
    }
  }
  return next;
}

// I due clic definiscono l'asse del colmo. Le estremità sono le intersezioni
// con il contorno, anche se il puntatore non è esattamente sul bordo.
export function dividiFalda(f:Falde[number],a:PuntoFv,b:PuntoFv,id:string,nome:string):Falde {
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(len<.2) throw Error("Scegli due punti distinti lungo il colmo.");
  const distanza=(p:PuntoFv)=>((p.x-a.x)*dy-(p.y-a.y)*dx)/len;
  const lato=(p:PuntoFv)=>Math.abs(distanza(p))<.0001?0:distanza(p);
  const linee:PuntoFv[]=[];
  const parti=[1,-1].map(segno=>{
    const punti:PuntoFv[]=[];
    f.punti.forEach((p,i)=>{
      const q=f.punti[(i+1)%f.punti.length],u=lato(p),v=lato(q);
      if(u*segno>=0) punti.push(p);
      if(!u && segno===1) linee.push(p);
      if(u*v<0){
        const t=u/(u-v),r={x:p.x+t*(q.x-p.x),y:p.y+t*(q.y-p.y)};
        punti.push(r);
        if(segno===1) linee.push(r);
      }
    });
    const profondita=Math.max(...punti.map(p=>segno*distanza(p)));
    const azimut=(360+Math.atan2(segno*dy,-segno*dx)*180/Math.PI)%360;
    return {punti,profondita,azimut};
  });
  if(linee.length!==2 || parti.some(p=>p.punti.length>64||!poligonoValido(p.punti)))
    throw Error("Il colmo deve attraversare due lati e creare due falde valide.");
  const quota=Math.tan((f.inclinazione||25)*Math.PI/180)*Math.min(...parti.map(p=>p.profondita));
  return parti.map<Falde[number]>(({punti,profondita,azimut},i)=>({...f,id:i?id:f.id,nome:i?nome:f.nome,
    punti,azimut,misuraSolar:undefined,inclinazioneStimata:true,inclinazione:Math.atan2(quota,profondita)*180/Math.PI}));
}
