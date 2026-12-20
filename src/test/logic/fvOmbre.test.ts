import {it,expect} from "vitest";
import {Vector3} from "three";
import {soleItalia,calcolaOmbre} from "@/components/fotovoltaico/tetto/ombreDinamiche";
it("Milano, notte e mezzogiorno",()=>{
 expect(soleItalia("2026-12-21",0,45.48,9.2).z).toBeLessThan(0);
 expect(soleItalia("2026-12-21",720,45.48,9.2).z).toBeGreaterThan(0);
});
it("ombra soltanto sul primo modulo",()=>{
 const box=(x:number)=>({vertici:[{x,y:0,z:0},{x:x+1,y:0,z:0},{x:x+1,y:1,z:0},{x,y:1,z:0}]});
 expect(calcolaOmbre({facce:[]} as Parameters<typeof calcolaOmbre>[0],[box(0),box(2)],[{...box(0),altezza:1}],new Vector3(0,0,1))).toEqual([100,0]);
});
