import {describe,it,expect} from "vitest";
import {leggiPagine,ricostruisciStorico} from "@/lib/manutenzione/storico";
describe("Visite impianto",()=>{
 it("mantiene data e stato dei ticket senza rapporto e non duplica i rapporti",()=>{
 const ticket={id:"1",subject:"Verifica",status:"risolto",created_at:"2026-01-02"};
 const [r]=ricostruisciStorico([ticket],[]);
 expect(r).toMatchObject({created_at:ticket.created_at,stato:ticket.status});
 const rapporto={...r,id:"r"};
 expect(ricostruisciStorico([ticket],[rapporto,rapporto])).toHaveLength(1);
 });
 it.each([501,1500])("legge %i record senza saltare righe",async(length)=>{
 const rows=Array.from({length},(_,i)=>i);
 expect(await leggiPagine(async(a,b)=>({data:rows.slice(a,b+1),error:null}))).toEqual(rows);
 });
 it("scarta dati parziali in caso di errore",async()=>{
 await expect(leggiPagine(async a=>({data:Array(250).fill(1),error:a?new Error("offline"):null}))).rejects.toThrow("offline");
 });
});
