import {it,expect} from "vitest";
import {separaExtraKit} from "@/lib/fotovoltaico/extraKit";
it("sottrae una volta sola le quantità incluse e conserva la wallbox",()=>{
 const c={listino_id:"cavo",descrizione:"Cavo",quantita:25}, w={listino_id:"wall",descrizione:"Wallbox",quantita:1};
 const esito=separaExtraKit([c,c,w],[{famigliaId:"cavo",nome:"Cavo FV",quantita:40}]);
 expect(esito.rimasti).toEqual([{...c,quantita:10},w]);
 expect(esito.inclusi.map(x=>x.quantita)).toEqual([25,15]);
 expect(c.quantita).toBe(25);
});
it("non confonde prodotti omonimi di famiglie diverse",()=>{
 expect(separaExtraKit([{listino_id:"a",descrizione:"Kit",quantita:1}],[{famigliaId:"b",nome:"Kit",quantita:1}]).inclusi).toEqual([]);
});
it("riconosce una voce con descrizione completa dopo la riapertura",()=>{
 const c={listino_id:null as null,descrizione:"Cavo — Solare isolato",quantita:40};
 expect(separaExtraKit([c],[{nome:"Cavo",descrizione:"Solare isolato",quantita:40}]).rimasti).toEqual([]);
});
