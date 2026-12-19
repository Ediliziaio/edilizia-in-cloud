import {it,expect,vi} from "vitest";
import {settimanaDi,verificaSettimana,type PianoTurni,type BozzaLetta} from "@/lib/programmazione/settimanaSquadra";
const date=["2027-01-11","2027-01-13"];
const piano:PianoTurni={date,persone:["a","a","b"],commessa:{id:"o",cliente:"Demo",codice:null,descrizione:null,indirizzo:null,inizio:null},faseId:"f",inizio:"08:00",fine:"12:00"};
const leggi=async(g:string):Promise<BozzaLetta>=>({esiste:g===date[0],versione:3,stato:"bozza",interventi:[]});
it("include la domenica della settimana corrente anche nel cambio ora",()=>{
 expect(settimanaDi("2027-03-28")).toEqual([22,23,24,25,26,27,28].map(d=>"2027-03-"+d));
});
it("conserva le giornate complete e aggiunge le altre come parziali",async()=>{
 const b=await verificaSettimana(piano,leggi,async()=>({versioni:{[date[0]]:3,[date[1]]:0},problemi:[]}));
 expect(b.giornate.map(g=>g.parziale)).toEqual([false,true]);
 expect(b.giornate[0].interventi[0]).toMatchObject({persone:["a","b"],faseId:"f",orderId:"o"});
 expect(b.giornate[0].interventi[0].id).not.toEqual(b.giornate[1].interventi[0].id);
});
it("blocca un cambio versione durante il controllo",async()=>{
 await expect(verificaSettimana(piano,leggi,async()=>({versioni:{[date[0]]:4,[date[1]]:0},problemi:[]}))).rejects.toThrow("collega");
});
it("non modifica giornate pubblicate",async()=>{
 await expect(verificaSettimana(piano,async g=>({...await leggi(g),stato:"pubblicata"}),vi.fn())).rejects.toThrow("pubblicata");
});
