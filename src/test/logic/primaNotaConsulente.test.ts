import {describe,it,expect} from "vitest";
import {leggiPrimaNota,confrontoPrimaNota} from "@/lib/paghe/primaNotaConsulente";
import type {RigaF24} from "@/lib/paghe/riepilogoF24";

const pagina = ["PRIMANOTA","DITTA | 1 | CF TEST | ***GENERALE*** | DATA","PAGINA | PAGINA | 1","MESE","Settembre 2026",
 "Netto in busta | 1.100,00","Saldo debito/credito Uniemens | 310,00",
 "Contributi Inps c/ditta | 10,55","Contributi Inps c/dipendente | 5,00",
 "A | 100,00 Irpef 1001","D | 100,00 Irpef 1001","D | 12,00 Irpef 3802",
 "TOTALE irpef dovuta del period | 112,00","A | 10,00 Rimborso credito 1701 mese",
 "Totale crediti e sospensiva | 10,00","Totale Ratei del mese | 50,00","Totale Inail del mese | 42,00"];
const leggi=(p=pagina)=>leggiPrimaNota([p],"TEST",2026,9);
const righe:RigaF24[] = ["DM10","CXX","1001","3802","1701"].map((codice,i):RigaF24=>({
  id:codice,codice,sezione:i<2?"inps":i===3?"regioni":"erario",causale:i<2?codice:null,
  mese:9,anno:i===3?2025:2026,ente:null,debito:[310,16,100,12,0][i],credito:i===4?10:0
}));
describe("Prospetto generale paghe",()=>{
 it("arrotonda CXX, distingue crediti e addizionali precedenti e ripete senza accumulare",()=>{
   for(let i=0;i<2;i++) expect(confrontoPrimaNota(leggi(),righe).every(r=>r.ok)).toBe(true);
 });
 it("segnala errori opposti anche a saldo invariato",()=>{
   const r=righe.map((v,i)=>({...v,debito:v.debito+[1,-1,0,0,0][i]}));
   expect(confrontoPrimaNota(leggi(),r).filter(v=>!v.ok)).toHaveLength(2);
 });
 it("rifiuta CF, periodo, pagine e totali incoerenti",()=>{
   expect(()=>leggiPrimaNota([pagina],"ALTRO",2026,9)).toThrow();
   expect(()=>leggiPrimaNota([pagina],"TEST",2026,8)).toThrow();
   expect(()=>leggiPrimaNota([pagina,pagina],"TEST",2026,9)).toThrow();
   expect(()=>leggi(pagina.filter(v=>!v.includes("3802")))).toThrow();
   expect(()=>confrontoPrimaNota(leggi(),righe.map(r=>({...r,anno:2025})))).toThrow();
 });
 it("controlla la Cassa Edile separatamente dal versamento",()=>{
   const p=[...pagina,"Contributi c/Ditta | 15,00","Contributi c/Dipendente | 5,00","Accantonamento | 30,00"];
   expect(()=>leggi([...p,"Totale da versare Cassa edile | 51,00"])).toThrow();
   expect(leggi([...p,"Totale da versare Cassa edile | 50,00"]).cassa).toBe(5000);
 });
 it("IVA, professionisti e ravvedimenti nello stesso F24 non fermano il confronto",()=>{
   const altra=(codice:string,extra:Partial<RigaF24>={}):RigaF24=>({id:"x"+codice,codice,sezione:"erario",causale:null,mese:9,anno:2026,ente:null,debito:77,credito:0,...extra});
   const r=[...righe,altra("6009",{mese:null}),altra("1040"),altra("1001",{mese:8})];
   expect(confrontoPrimaNota(leggi(),r)).toEqual(confrontoPrimaNota(leggi(),righe));
 });
 it("un tributo del personale che il prospetto non ha resta una differenza",()=>{
   const r=[...righe,{...righe[2],id:"y",codice:"4731"}];
   expect(confrontoPrimaNota(leggi(),r).filter(v=>!v.ok).map(v=>v.codice)).toEqual(["4731"]);
 });
 it("evidenzia una riga F24 mancante",()=>{
   expect(confrontoPrimaNota(leggi(),righe.slice(1)).find(r=>r.codice==="DM10")?.ok).toBe(false);
 });
});
