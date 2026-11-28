import { FINITURE_PRANZO } from "../../../../shared/planimetrie/catalogoPranzo";
import type { PezzoPranzo } from "../../../../shared/planimetrie/geometriaPranzo";
import type { Forma } from "./simboli";

export function formePranzo(pezzi: PezzoPranzo[], larghezza: number, profondita: number): Forma[] {
  const forme: Forma[] = [];
  // Ordine dal basso verso l'alto come nel modello. Per le gambe inclinate
  // il bordo comprende sia il piede sia l'attacco sotto il sedile.
  for(const pezzo of pezzi.filter(v=>v.mostraInPianta).sort((a,b)=>a.sezioni.at(-1)!.quota-b.sezioni.at(-1)!.quota)) {
    const sezioni=pezzo.sezioni;
    const prima=sezioni[0].contorno, ultima=sezioni.at(-1)!.contorno;
    const centro=(p: typeof prima) => p.reduce((v,q)=>({x:v.x+q.x/p.length,y:v.y+q.y/p.length}),{x:0,y:0});
    const a=centro(prima), b=centro(ultima);
    const tinta=pezzo.materiale === "vetro" ? "none" : FINITURE_PRANZO[pezzo.materiale];
    if(Math.hypot(b.x-a.x,b.y-a.y)>.018) {
      const dx=b.x-a.x,dy=b.y-a.y;
      const proiezione=(p:typeof a)=>-dy*p.x+dx*p.y;
      const tangenti=(contorno: typeof prima)=>contorno.reduce(([min,max],v)=>[proiezione(v)<proiezione(min)?v:min,proiezione(v)>proiezione(max)?v:max],[contorno[0],contorno[0]]);
      const [p0,p1]=tangenti(prima), [p2,p3]=tangenti(ultima);
      forme.push({punti:[p0,p1,p3,p2].map(p=>({x:p.x*larghezza,y:p.y*profondita})),chiuso:true,riempimento:tinta,sottile:true});
    }
    const area=(profilo:typeof prima)=>Math.abs(profilo.reduce((somma,p,i)=>{const q=profilo[(i+1)%profilo.length];return somma+p.x*q.y-q.x*p.y;},0));
    const larga=sezioni.reduce((massima,v)=>area(v.contorno)>area(massima.contorno)?v:massima);
    forme.push({punti:larga.contorno.map(p=>({x:p.x*larghezza,y:p.y*profondita})),chiuso:true,riempimento:tinta});
  }
  return forme;
}
