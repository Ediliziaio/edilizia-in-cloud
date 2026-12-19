import {limitiDisegno,type DisegnoCommercialeFv} from "./fvDisegnoCommerciale.ts";

// Le coordinate della pianta manuale sono misure sulla falda, non una proiezione a terra.
export function profiloFalda(p:DisegnoCommercialeFv) {
  const b=limitiDisegno(p);
  const ang=(p.schema3d?.pendenza ?? 20)*Math.PI/180;
  const altezza=p.schema3d?.altezza ?? 8;
  const invertita=p.schema3d?.invertita===true;
  const centro=b.y+b.h/2;
  const doppia=p.falde.length===2 && p.falde.every(f=>{
    const yy=f.punti.map(v=>v.y);
    return Math.max(...yy)<=centro+.0001 || Math.min(...yy)>=centro-.0001;
  });
  const quota=(y:number)=>{
    const salita=doppia ? b.h/2-Math.abs(y-centro) : y-b.y;
    return altezza+(invertita ? (doppia?b.h/2:b.h)-salita : salita)*Math.sin(ang);
  };
  return {doppia,quota,coseno:Math.cos(ang)};
}
