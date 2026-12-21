import {it,expect} from "vitest";
import {scartiVendite} from "@/lib/orders/generali/scartiVendite";
const unita=[{id:"a",nome:"A",importo:100},{id:"b",nome:"B",importo:200}];
const voce=(figliaId:string|null,importo:number)=>({figliaId,importo,tipo:"ricavo" as const,categoria:"vendite" as const});
it("somma più righe per unità e ignora le unità divise",()=>{
 expect(scartiVendite([...unita,{...unita[0],id:"c",divisa:true}],[voce("a",30),voce("a",70),voce("b",200)],300)).toBeNull();
});
it("separa riferimento, piano e prezzi senza compensare le differenze",()=>{
 const r=scartiVendite(unita,[voce("a",110),voce("b",190)],310);
 expect(r).toMatchObject({base:31000,piano:30000,totale:30000});
 expect(r?.righe).toHaveLength(2);
});
it("non inventa prezzi o collegamenti mancanti",()=>{
 expect(scartiVendite([{...unita[0],importo:null}],[voce(null,10)],null)).toMatchObject({totale:null,libere:1,righe:[{budget:null,prezzo:null}]});
});
