import { describe, expect, it } from "vitest";
import { SEDIE_PRANZO, TAVOLI_PRANZO } from "../../../../shared/planimetrie/catalogoPranzo";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { vociCatalogoArredi } from "../../../components/planimetrie/editor/catalogo";
import { formeSimbolo } from "../esporta/simboli";
import { CostruttoreMesh } from "./costruttore";
import { costruisciElemento } from "./elementi";

for (const [tipo, gruppo] of [["sedia",SEDIE_PRANZO],["tavolo",TAVOLI_PRANZO]] as const) {
  describe(tipo, () => {
    it("offre dieci forme distinte al catalogo e al PDF", () => {
      const catalogo=vociCatalogoArredi("",true);
      const simboli=gruppo.map(scheda=>{
        expect(catalogo.find(v=>v.tipo===tipo && v.modello===scheda.id)).toMatchObject(scheda.misure!);
        return JSON.stringify(formeSimbolo(tipo,100,100,undefined,scheda.id).map(p=>p.punti));
      });
      expect(new Set(simboli).size).toBe(10);
    });
    it.each([...gruppo])("$nome mantiene l'ingombro dichiarato dopo rotazione", ({id,misure}) => {
      const scheda=modelloArredo(tipo,id);
      expect(scheda?.misure).toEqual(misure);
      const l=misure!.larghezza/100, p=misure!.profondita/100, h=misure!.altezza/100;
      const centro={x:3.3,z:-8.1}, r=.654;
      const mesh=new Map<string,CostruttoreMesh>();
      costruisciElemento(tipo,centro,r,{l,p,h,modello:id},materiale=>{
        if (!mesh.has(materiale)) mesh.set(materiale,new CostruttoreMesh());
        return mesh.get(materiale)!;
      });
      const punti=[...mesh.values()].flatMap(m=>{
        expect(m.normali.every(Number.isFinite)).toBe(true);
        return Array.from({length:m.posizioni.length/3},(_,i)=>{
          const x=m.posizioni[3*i]-centro.x, z=m.posizioni[3*i+2]-centro.z;
          return [x*Math.cos(r)+z*Math.sin(r),m.posizioni[3*i+1],z*Math.cos(r)-x*Math.sin(r)];
        });
      });
      for(const [asse,min,max] of [[0,-l/2,l/2],[1,0,h],[2,-p/2,p/2]]) {
        expect(Math.min(...punti.map(p=>p[asse]))).toBeCloseTo(min,5);
        expect(Math.max(...punti.map(p=>p[asse]))).toBeCloseTo(max,5);
      }
      const forme=formeSimbolo(tipo,l,p,undefined,id).flatMap(f=>f.punti);
      expect(Math.max(...forme.map(v=>Math.abs(v.x)))).toBeCloseTo(l/2,5);
      expect(Math.max(...forme.map(v=>Math.abs(v.y)))).toBeCloseTo(p/2,5);
    });
  });
}
