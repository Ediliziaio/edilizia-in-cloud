import { describe, expect, it, vi } from "vitest";
import { spostaPersonaSettimana } from "@/lib/programmazione/settimana";
import { salvaGiornate, verificaGiornate } from "@/lib/programmazione/salvataggi";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";
const i: Intervento={id:"i1",tipo:"commessa",orderId:"c1",codice:"C1",titolo:"Milano",indirizzo:null,faseId:null,inizio:"08:00",fine:"12:00",persone:["mario","luca"],capoId:"mario",mezzi:["furgone"],esterni:["ditta"],note:"posa"};
const da:Giornata={giorno:"2026-12-07",interventi:[i]};const a:Giornata={giorno:"2026-12-08",interventi:[],parziale:true};
const dato={giorno:da.giorno,interventoId:i.id,personaId:"mario"};
describe("spostamento settimanale della sola persona",()=>{
 it("conserva colleghi, mezzi e ditte nel giorno originale, senza mutare gli input",()=>{
  const [prima,dopo]=spostaPersonaSettimana(da,a,dato);
  expect(prima.interventi[0]).toMatchObject({persone:["luca"],capoId:null,mezzi:["furgone"],esterni:["ditta"]});
  expect(dopo.interventi[0]).toMatchObject({persone:["mario"],capoId:"mario",mezzi:[],esterni:[],note:"posa"});
  expect(dopo.interventi[0].id).not.toBe(i.id);expect(i.persone).toEqual(["mario","luca"]);expect(a.interventi).toEqual([]);
 });
 it("unisce un'attività equivalente senza duplicare la persona o cambiare capo esistente",()=>{
  const target={...a,interventi:[{...i,id:"i2",persone:["mario","carlo"],capoId:"carlo"}]};
  const [,r]=spostaPersonaSettimana(da,target,dato);expect(r.interventi).toHaveLength(1);expect(r.interventi[0]).toMatchObject({persone:["mario","carlo"],capoId:"carlo"});
 });
 it("due lavorazioni/orari diversi sullo stesso cantiere rimangono distinti",()=>{
  const [,r]=spostaPersonaSettimana(da,{...a,interventi:[{...i,id:"i2",faseId:"fase2"}]},dato);expect(r.interventi).toHaveLength(2);
 });
 it("non unisce interventi liberi senza fonte con titoli differenti",()=>{
  const src:Giornata={...da,interventi:[{...i,orderId:null,tipo:"altro" as const}]};
  expect(spostaPersonaSettimana(src,{...a,interventi:[{...src.interventi[0],id:"i2",titolo:"Ufficio"}]},dato)[1].interventi).toHaveLength(2);
 });
 it("rifiuta stessa data e un'origine che non contiene più la persona",()=>{
  expect(()=>spostaPersonaSettimana(da,da,dato)).toThrow("diversa");
  expect(()=>spostaPersonaSettimana({...da,interventi:[]},a,dato)).toThrow("cambiata");
 });
});
describe("contratto salvataggio multiplo",()=>{
 it("il servizio non disponibile fallisce senza chiamate giornaliere di ripiego",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:null,error:{code:"PGRST202"}});
  await expect(salvaGiornate({rpc},"azienda",[da])).rejects.toMatchObject({code:"PGRST202"});expect(rpc).toHaveBeenCalledTimes(1);
 });
 it("le assenze bloccanti restano proposte e non invocano il salvataggio",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:{versioni:{[da.giorno]:2},problemi:[{giorno:da.giorno,tipo:"assenza",bloccante:true}]},error:null});
  await expect(salvaGiornate({rpc},"azienda",[da])).rejects.toThrow("Nessuna giornata modificata");expect(rpc).toHaveBeenCalledTimes(1);
 });
 it("un permesso orario non diventa un blocco e la richiesta è unica per tutti i giorni",async()=>{
  const versioni={[da.giorno]:2,[a.giorno]:0};
  const rpc=vi.fn().mockResolvedValueOnce({data:{versioni,problemi:[{giorno:da.giorno,tipo:"assenza_oraria",bloccante:false}]},error:null}).mockResolvedValueOnce({data:{versioni:{[da.giorno]:3,[a.giorno]:1},giaApplicata:false},error:null});
  await salvaGiornate({rpc},"azienda",[da,a],{richiesta:"richiesta-stabile"});
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(["programmazione_verifica_giorni","programmazione_salva_giorni"]);
  expect(rpc.mock.calls[1][1]).toMatchObject({p_versioni:versioni,p_richiesta:"richiesta-stabile",p_giornate:[da,a]});
 });
 it("l'anteprima approvata usa le versioni osservate, senza rileggere una versione nuova per sovrascriverla",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:null,error:{code:"PT409"}});
  await expect(salvaGiornate({rpc},"azienda",[da],{versioni:{[da.giorno]:4},richiesta:"id"})).rejects.toMatchObject({code:"PT409"});
  expect(rpc).toHaveBeenCalledOnce();expect(rpc.mock.calls[0][1].p_versioni).toEqual({[da.giorno]:4});
 });
 it("risposte tronche non si trasformano in conferme di successo",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:{versioni:{}},error:null});
  await expect(verificaGiornate({rpc},"azienda",[da])).rejects.toThrow("non è disponibile");
  await expect(salvaGiornate({rpc},"azienda",[da],{versioni:{[da.giorno]:0}})).rejects.toThrow("Esito non verificabile");
 });
});
