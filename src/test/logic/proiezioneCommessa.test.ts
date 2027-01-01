import { expect, it } from "vitest";
import { proietta, flussiCommessa, simulaMargine } from "@/lib/orders/proiezioneCommessa";
import type { QuadroPagamenti } from "@/lib/orders/quadroPagamenti";
import { riconcilia, type Ordine } from "@/lib/orders/consumoAcquisto";

const base = { ricavo:115000, budget:88000, registrati:45000, progresso:50, struttura:8000, ordini:9000, subappalti:11000, rettifica:0 };
it.each([
  ["piano", 115000,88000,27000],
  ["anticipo",115000,88000,27000],
  ["ritardo",115000,88000,27000],
  ["rientro",115000,86000,29000],
  ["rincaro",115000,94800,20200],
  ["variante approvata",127000,95000,32000],
  ["variante non approvata",115000,95000,20000],
  ["saldo differito",115000,88000,27000],
  ["perdita",115000,118000,-3000],
] as const)("chiusura %s", (_,ricavo,registrati,margine) => {
  expect(proietta({...base,ricavo,registrati,progresso:100,ordini:0,subappalti:0})).toMatchObject({diretto:margine,dopo:margine-8000});
});
it("al terzo mese intercetta la perdita col lavoro all'80%", () => {
  expect(proietta({...base,registrati:92500,progresso:80,ordini:3000,subappalti:6000}))
    .toMatchObject({diretto:-625,dopo:-8625,perdita:true,sforamento:true});
});
it("tiene conto degli impegni e del fabbisogno libero senza duplicare gli ordini", () => {
  expect(proietta({...base,ordini:40000,libero:20000})?.costo).toBe(116000);
  expect(proietta({...base,struttura:null,rettifica:null})).toMatchObject({margineConsumo:null,dopo:null,parziale:true});
});
it.each([{progresso:0},{progresso:null},{progresso:101},{subappalti:null},{rettifica:NaN},{budget:Infinity}])("sospende per %j", patch => {
  expect(proietta({...base,...patch})).toBeNull();
});
it("riconosce una fattura anticipata e un DDT in attesa senza cambiare il margine sui consumi", () => {
  const ordine: Ordine = {id:"p", ordinato:16000,registrato:16000,costiDiretti:["c"],fatture:[{id:"f"}],oda_number:null};
  const fonti: Parameters<typeof riconcilia>[1] = {
    saldi:[{riga:"i",consegnati:100,usati:50,disponibili:50,rientrati:0}],
    righe:[{id:"r",purchase_order_id:"p",quantity:100,order_item_id:"i",unit_of_measure:"m",line_total:16000}],
    consegne:[{id:"a",riga_id:"d",consegna_origine_id:null,purchase_order_item_id:"r",order_item_id:"i",quantita:100,unita_misura:"m",tipo:"ingresso"}],
    quote:[{id:"q",ddt_riga:"d",quantita_ddt:100,rettifica_di:null,fattura_id:"f",unita_ddt:"m",fattura:{stato:"contabilizzata",company_cost_id:"c"}}],
  };
  expect(riconcilia({...ordine,registrato:13000},fonti)).toBeNull();
  const anticipo = riconcilia(ordine,fonti);
  const tardiva = riconcilia({...ordine,registrato:0,costiDiretti:[],fatture:[]},{...fonti,quote:[]});
  expect(anticipo?.consumato).toBe(8000);
  expect(tardiva?.provvisorio).toBe(8000);
  for (const rettifica of [anticipo!.consumato - ordine.registrato,0,tardiva!.provvisorio]) {
    expect(proietta({...base,registrati:base.registrati-rettifica,ordini:base.ordini+rettifica,rettifica}))
      .toMatchObject({margineConsumo:12500,diretto:25000});
  }
});
it("il fabbisogno considera anche i giorni fra le scadenze a 30/60/90 giorni", () => {
  const q = { oggi:"2027-01-01",rate:[
    {expected_date:"2027-01-31",amount:20000,incassato:2000,residuo:18000},
    {expected_date:"2026-12-01",amount:5000},{expected_date:null,amount:900},
  ],uscite:[{scadenza:"2027-01-08",residuo:15000},{scadenza:null,residuo:2000},
    {scadenza:"2027-01-12",residuo:10000,stato:"fattura_da_arrivare"}] } as QuadroPagamenti;
  expect(flussiCommessa(q,2000)).toEqual({fabbisogno:13000,saldi:[5000,5000,5000],incerti:5900,daDatare:2000});
  expect(flussiCommessa(q,2000,31)?.saldi).toEqual([-13000,-13000,5000]);
  expect(flussiCommessa({...q,oggi:"2027-02-31"},0)).toBeNull();
});
it("simula in centesimi",()=>{
  expect(simulaMargine(-100,12000,7000,0.12)).toBe(4900.12);
  expect(simulaMargine(100,0,-1,0)).toBeNull();
});
