import {creaTurno,allertaMeteo} from "@/lib/programmazione/turniMeteo";
import {liberaTra,etichettaTurno,impegniPerRisorsa} from "@/lib/programmazione/risorseOrarie";
import {it,expect} from "vitest";
import {avvisi, ripetiSuGiorni, spostaCompleta, type Giornata, type Intervento} from "@/lib/programmazione/giornata";

it.each([[5,3],[30,12],[150,50]])("da lunedì a sabato con %i addetti e %i commesse",(n,m)=>{
  const interventi=Array.from({length:m},(_,k):Intervento=>({
    id:"i"+k,tipo:"commessa",orderId:"o"+k,titolo:"Cantiere "+k,indirizzo:null,codice:null,faseId:null,
    persone:Array.from({length:n},(_,i)=>i).filter(i=>i%m===k).map(i=>"p"+i),
    capoId:"p"+k,mezzi:["m"+k],inizio:"08:00",fine:"12:00",note:"Accesso "+k,
  }));
  const lun:Giornata={giorno:"2026-12-14",interventi};
  const [mar,mer,gio,ven,sab]=ripetiSuGiorni(lun,[15,16,17,18,19].map(x=>"2026-12-"+x),giorno=>new Set(giorno.endsWith("15")?["p0"]:[]));
  expect(avvisi(lun,new Set())).toEqual([]);
  expect(mar.interventi[0].capoId).toBeNull();
  expect(mar.interventi.flatMap(i=>i.persone)).toHaveLength(n-1);
  expect(avvisi(mer,new Set(["p0"]))).toContainEqual(expect.objectContaining({tipo:"assente",personaId:"p0"}));
  const origine=gio.interventi[0];
  const riparo:Intervento={...origine,id:"riparo",orderId:"interno",persone:[],mezzi:[],inizio:null,fine:null,capoId:null,note:"Interni"};
  expect(spostaCompleta(gio,origine.id,gio.interventi[1].id)).toBe(gio);
  expect(spostaCompleta(gio,origine.id,"inesistente")).toBe(gio);
  const pioggia=spostaCompleta({...gio,interventi:[...gio.interventi,riparo]},origine.id,riparo.id);
  expect(pioggia.interventi[m]).toMatchObject({persone:origine.persone,capoId:"p0",mezzi:["m0"],inizio:"08:00",fine:"12:00",note:"Interni"});
  expect(pioggia.interventi[0]).toMatchObject({persone:[],mezzi:[],capoId:null,inizio:null,fine:null,note:"Accesso 0"});
  expect(origine.persone.length).toBeGreaterThan(0);
  ven.interventi.push({...ven.interventi[0],id:"secondo",persone:["p0"],inizio:"11:00",fine:"14:00"});
  expect(avvisi(ven,new Set()).map(a=>a.tipo).sort()).toEqual(["doppio_mezzo","doppio_persona"]);
  sab.interventi.push({...sab.interventi[0],id:"secondo",persone:["p0"],inizio:"12:00",fine:"14:00"});
  expect(avvisi(sab,new Set())).toEqual([]);
  expect(lun.interventi.flatMap(i=>i.persone)).toHaveLength(n);
});

it("valuta intervalli adiacenti, pause e assegnazioni senza orario",()=>{
 const i:Intervento={id:"1",tipo:"altro",orderId:null,codice:null,titolo:"A",indirizzo:null,faseId:null,inizio:"08:00",fine:"12:00",persone:["a"],capoId:null,mezzi:["m"],note:null};
 const turni=impegniPerRisorsa([i,{...i,id:"2",inizio:"14:00",fine:"17:00"}],"persone").get("a");
 expect(liberaTra(turni,"12:00","14:00")).toBe(true);
 expect(liberaTra(turni,"12:00","14:01")).toBe(false);
 expect(liberaTra([{...i,fine:null}],"17:00","18:00")).toBe(false);
 expect(liberaTra(undefined,"22:00","06:00")).toBe(false);
 expect(etichettaTurno([i])).toBe("Libero dalle 12:00");
 expect(etichettaTurno(turni)).not.toContain("Libero dalle 12");
});

it("cambia anno senza perdere un minuto e intercetta mezzi e persone già assegnati",()=>{
 const i:Intervento={id:"1",tipo:"altro",orderId:null,codice:null,titolo:"A",indirizzo:null,faseId:null,inizio:"08:00",fine:"12:00",persone:["a"],capoId:"a",mezzi:["m"],note:"Deposito"};
 const oggi: Giornata = {giorno:"2026-12-31",interventi:[i]};
 const domani: Giornata = {giorno:"2027-01-01",interventi:[]};
 const [sera,alba]=creaTurno(oggi,domani,i,"22:30","06:00",false);
 expect(sera.interventi[0]).toMatchObject({inizio:"22:30",fine:"24:00"});
 expect(alba.interventi[0]).toMatchObject({inizio:"00:00",fine:"06:00",capoId:"a",mezzi:["m"],note:"Deposito"});
 expect(alba.interventi[0].id).not.toEqual(i.id);
 expect(i.inizio).toBe("08:00");
 for(const persone of [[],["a"]])expect(()=>creaTurno(oggi,{...domani,interventi:[{...i,persone,inizio:"05:59"}]},i,"22:00","06:00",false)).toThrow(persone.length?/Persona/:/Mezzo/);
 expect(()=>creaTurno(oggi,domani,i,"09:00","15:00",false)).toThrow();
});
it("segnala neve, temporali e pioggia senza inventare meteo mancante",()=>{
 expect(allertaMeteo()).toBe("");
 expect(allertaMeteo({code:61,precip:1})).toBe("");
 expect(allertaMeteo({code:61,precip:5})).toBe("Pioggia");
 expect(allertaMeteo({code:95,precip:0})).toBe("Temporali");
 expect(allertaMeteo({code:71,precip:1})).toBe("Neve");
});
