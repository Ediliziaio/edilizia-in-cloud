import {it,expect} from "vitest";
import {dividiFalda,ruotaTetto,verticiCollegati} from "@/components/fotovoltaico/tetto/perimetroFv";
import {puntiFaldaInQuota} from "../../../supabase/functions/_shared/fvGeometriaFalda";
import {areaPoligono} from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
const f={id:"a",nome:"A",inclinazione:30,inclinazioneStimata:true,azimut:180,punti:[{x:0,y:0},{x:12,y:0},{x:12,y:8},{x:0,y:8}]};
const taglio=()=>dividiFalda(f,{x:4,y:2},{x:4,y:6},"b","B");
it("conserva la superficie e congiunge le falde anche con colmo decentrato",()=>{
 const parti=taglio();
 expect(parti.reduce((n,p)=>n+areaPoligono(p.punti),0)).toBeCloseTo(96);
 const quote=parti.map(p=>Math.max(...puntiFaldaInQuota(p.punti,6,p.inclinazione,p.azimut).map(q=>q.z)));
 expect(quote[0]).toBeCloseTo(quote[1]);
});
it("rifiuta tagli esterni o tangenti",()=>{
 for(const x of [-1,0,12,15])expect(()=>dividiFalda(f,{x,y:1},{x,y:5},"b","B")).toThrow();
});
it("trascina l'estremo comune una volta sola e ruota entrambe le falde",()=>{
 const parti=taglio();
 const ps=parti[0].punti.map(p=>p.x===4&&p.y===0?{x:4,y:-1}:p);
 const next=verticiCollegati(parti,"a",ps);
 for(const q of next)expect(q.punti).toContainEqual({x:4,y:-1});
 const ruotate=ruotaTetto(next,25);
 ruotate.forEach((q,i)=>expect(areaPoligono(q.punti)).toBeCloseTo(areaPoligono(next[i].punti)));
});
