import { expect, it } from "vitest";
import { costoDaCedolini } from "@/lib/orders/costoDaCedolini";
import { distribuisciOre, eccezioniAttive } from "@/lib/orders/oreMensili";
import { caricoPerGiorno, riepilogoDisponibilita } from "@/lib/orders/disponibilitaCantiere";
import { riepilogaPrevisioni, type PianoPrevisto } from "@/lib/orders/previsionaleSalvato";
import { residuoManodopera, stimaConPaghe } from "@/lib/orders/proiezioneManodopera";

const giorni = ["2027-01-29","2027-02-01","2027-02-02"];
const p: PianoPrevisto = {
  ambito:{tipo:"fase",id:"f",faseId:"f"},persone:["m","l"],squadre:[],
  operai:[{id:"m",nome:"Mario",tariffa:26},{id:"l",nome:"Luca",tariffa:30}],
  giorni,dal:giorni[0],al:giorni[2],sabato:false,oreGiorno:8,microOreGiorno:8e6,
  eccezioni:{m:{"2027-02-01":2.5e6,"2027-02-02":0}},
};
const riga = {source:"employee" as const,employee_id:"m",phase_id:"f",planned_hours:640,cost_preventivo:16640,hours:640,cost_consuntivo:16640};
const fase = {id:"f",status:"in_corso" as const,percentuale:50};
it("distribuisce anche la mezza giornata ed esclude le date fuori dal periodo",()=>{
  expect(distribuisciOre(giorni,8e6,10.5e6)).toEqual({[giorni[0]]:8e6,[giorni[1]]:2.5e6,[giorni[2]]:0});
  expect(distribuisciOre(giorni,8e6,25e6)).toBeNull();
  expect(eccezioniAttive(giorni.slice(0,1),p.persone,8e6,p.eccezioni!)).toBeUndefined();
});
it("riapre la pianificazione, assorbe la voce e allinea budget, ore e disponibilità",()=>{
  const voce:PianoPrevisto={...p,ambito:{tipo:"voce",id:"v",faseId:"f"},giorni:[giorni[0]],microOreGiorno:2e6,eccezioni:undefined};
  const {fasi}=riepilogaPrevisioni([JSON.parse(JSON.stringify(p)),voce]);
  expect(fasi.get("f")).toMatchObject({ore:34.5,costo:993});
  expect(caricoPerGiorno([p,voce],new Set(["m"]),p.dal,p.al).map(x=>x.ore)).toEqual([8,2.5]);
  const dati=riepilogoDisponibilita({impegni:[],oreGiornaliere:{m:6},assegnazioniVerificate:true},["m"],giorni,8,p.eccezioni);
  expect(dati[0].date.map(d=>d.eccedenza)).toEqual([2,0]);
  const r=residuoManodopera([{...riga,planned_hours:10.5,cost_preventivo:273,hours:5,cost_consuntivo:130}],[fase],fasi);
  expect(r).toMatchObject({previste:34.5,budget:993,residue:29.5,costoResiduo:863});
});
const mesi=[1,2,3,4];
const rapportini=mesi.map(m=>({data_lavoro:"2027-0"+m+"-08",presenze_registrate:[{employee_id:"m",ore:160,costo:4160}]}));
const cedolini=[27.5,28,26.5,29].map((c,i)=>({employee_id:"m",mese:i+1,anno:2027,ore_lavorate:160,lordo:3000,contributi_datore:c*160-3000}));
const residuo=residuoManodopera([riga],[{...fase,status:"completata"}]);
const input={ricavo:115000,costi:90020,budget:90020,budgetOperai:16640,impegniExtra:0,registrato:16640,residuo};
it("115 mila euro, quattro mesi: rettifica una sola volta e conserva il budget",()=>{
  const c=costoDaCedolini({persone:residuo.persone,rapportini,cedolini});
  expect(c).toMatchObject({costoTotale:17760,differenza:1120,oreCoperte:640});
  expect(stimaConPaghe({...input,differenza:c.differenza!})).toMatchObject({margine:23860,delta:1120,aFine:17760});
  expect(input.budget).toBe(90020);
  expect(stimaConPaghe({...input,impegniExtra:500,differenza:1120})).toMatchObject({margine:23360});
  expect(stimaConPaghe({...input,budget:null,differenza:1120}).margine).toBeNull();
});
it("esclude i mesi mancanti, duplicati o incompleti, mantenendo il valore registrato",()=>{
  const c=costoDaCedolini({persone:residuo.persone,rapportini,cedolini:[cedolini[0],cedolini[1],cedolini[1],{...cedolini[2],contributi_datore:null}]});
  expect(c).toMatchObject({oreCoperte:160,oreScoperte:480,differenza:240,costoTotale:16880});
  expect(costoDaCedolini({persone:residuo.persone,rapportini:[...rapportini,...rapportini],cedolini}).oreCoperte).toBe(0);
});
it("proietta il ritmo di fase, azzera le residue alla chiusura",()=>{
  const r={...riga,hours:400,cost_consuntivo:10400};
  expect(residuoManodopera([r],[fase])).toMatchObject({residue:400,costoResiduo:10400});
  expect(residuoManodopera([r],[fase],undefined,true).residue).toBe(0);
});

it("la scheda delle persone include i piani e la sola quota non coperta dal calendario", async()=>{
  const {righeConPiano} = await import("@/lib/orders/proiezioneManodopera");
  const {laborEconomics}=await import("@/lib/orders/laborEconomics");
  const {fasi}=riepilogaPrevisioni([p]);
  const righe: import("@/lib/orders/laborEconomics").LaborLedgerRow[]=[{id:"x",employee_id:"m",phase_id:"f",hours_worked:4,total_cost:104,planned_hours:12,cost_preventivo:312,hourly_rate:26,employee:null}];
  const consuntivo=laborEconomics(righeConPiano(righe,fasi),false);
  expect(consuntivo).toMatchObject({budget:1032,hours:4,cost:104,plannedHours:36});
  expect(righe[0].cost_preventivo).toBe(312);
});
