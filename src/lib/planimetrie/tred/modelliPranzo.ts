import type { PezzoPranzo } from "../../../../shared/planimetrie/geometriaPranzo";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

export function costruisciModelloPranzo(pezzi: PezzoPranzo[], centro: {x:number; z:number}, rotazione: number,
  l: number, p: number, h: number, costruttore: (materiale: string) => CostruttoreMesh) {
  const c=Math.cos(rotazione), s=Math.sin(rotazione);
  for (const pezzo of pezzi) {
    const mesh=costruttore(pezzo.materiale);
    const anelli=pezzo.sezioni.map(sezione=>sezione.contorno.map(({x,y}): V3 =>
      [centro.x+x*l*c-y*p*s, h*sezione.quota, centro.z+x*l*s+y*p*c]));
    mesh.anelliOrizzontali(anelli,false);
    // I traversi curvi degli schienali richiedono un tappo concavo triangolato.
    for(const alto of [false,true]) {
      const anello=alto?anelli[anelli.length-1]:anelli[0];
      mesh.orizzontale(anello.map(([x,,z])=>({x,y:z})),anello[0][1],alto);
    }
  }
}
