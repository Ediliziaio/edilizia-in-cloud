import { expect,it } from "vitest";
import { autonomiaScorta, intervalloScorta, type RapportoScorta } from "@/lib/magazzino/autonomiaScorta";

const periodo=intervalloScorta(new Date(2026,11,13,12));
const materiale={stock_item_id:"s",quantita:6,unita:"pz",provenienza:"magazzino"};
const rapporti:RapportoScorta[]=Array.from({length:30},(_,i)=>({
  id:String(i),data_lavoro:i<18?"2026-11-"+(13+i):"2026-12-"+String(i-17).padStart(2,"0"),
  stato:"approvato",annullato_at:null as string|null,materiali_usati:[materiale],
}));
it("30 giorni completi, 6 pezzi al giorno e 24 disponibili danno 4 giorni di autonomia",()=>{
  expect(autonomiaScorta(rapporti,periodo,"s","pz",24)).toEqual({mese:180,settimana:42,media:6,autonomia:4,esclusi:0});
});
it("non conteggia altre fonti, altri prodotti, annullamenti, oggi o rapporti da approvare",()=>{
  const r=rapporti[29];
  const righe=[{...r,annullato_at:"oggi"},{...r,stato:"inviato"},{...r,data_lavoro:"2026-12-13"},
    {...r,materiali_usati:[{...materiale,stock_item_id:"altro"},...["cliente","acquistato","fornitore","cantiere",""].map(provenienza=>({...materiale,provenienza}))]}];
  expect(autonomiaScorta(righe,periodo,"s","pz",24)).toMatchObject({mese:0,autonomia:null});
});
it("evita proiezioni per consumi sporadici, inattivi, saldo incerto o unità discordanti",()=>{
  for(const rr of [rapporti.slice(-2),rapporti.slice(0,20),[...rapporti,{...rapporti[29],id:"kg",materiali_usati:[{...materiale,unita:"kg"}]}]]) {
    expect(autonomiaScorta(rr,periodo,"s","pz",24).autonomia).toBeNull();
  }
  expect(autonomiaScorta(rapporti,periodo,"s","pz",null).autonomia).toBeNull();
  expect(()=>autonomiaScorta([...rapporti,rapporti[0]],periodo,"s","pz",24)).toThrow();
});
