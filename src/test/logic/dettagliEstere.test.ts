import {it,expect} from "vitest";
import {parti,residuo} from "@/lib/fatturazione/dettagliEstere";
it("calcola residuo e arrotonda al centesimo",()=>{
 expect(residuo("1000,25",["100","50,25"],"1,05")).toEqual({saldo:850,euro:892.5});
 expect(residuo("0.01",[],"0.5").euro).toBe(0.01);
 expect(residuo("10",["10"],"1").saldo).toBe(0);
});
it("rifiuta dati ambigui e doppi acconti",()=>{
 expect(()=>residuo("10",["11"],"1")).toThrow();
 expect(()=>residuo("10",[],"0")).toThrow();
 expect(()=>residuo("1.234,56",[],"1")).toThrow();
});
it("blocca pagine senza identificativo o in ordine ambiguo",()=>{
 expect(parti(["FUE/A","","FUE/B"])).toEqual([]);
 expect(parti(["FUE/A","FUE/B","FUE/A"])).toEqual([]);
 expect(parti(["FUE/A","FUE/A","FUE/B"])).toHaveLength(2);
});
import {cambioStorico} from "@/lib/fatturazione/dettagliEstere";
it("cambio storico senza sostituzione del giorno",()=>{
 const csv="Date,USD,CHF\n2025-01-03,1.25,0.90";
 expect(cambioStorico(csv,"2025-01-03","USD")).toBe("0.80000000");
 expect(()=>cambioStorico(csv,"2025-01-04","CHF")).toThrow();
 expect(()=>cambioStorico(csv,"2025-01-03","RON")).toThrow();
});

import {ripartoIva} from "@/lib/fatturazione/estere";
import {leggi} from "@/lib/fatturazione/verificaEstere";
it("riconosce il pagato CHF senza usare la scadenza",()=>{
 const r=leggi("test.pdf","abc","Data: 26/11/2024 Data di scadenza: 27/12/2024 Totale 1.000,00 CHF Pagato 911,50 CHF");
 expect(r).toMatchObject({data:"2024-11-26",importo:"1000.00",pagato:"911.50"});
});
it("compensa anticipi, accrediti e addebiti e converte senza arrotondare il tasso inverso",()=>{
 expect(residuo("1000",["250","50","125"],"0.92",["25"],true)).toEqual({saldo:600,euro:652.17});
 expect(()=>residuo("10",["12"],"1",["1"])).toThrow();
});
it("controlla basi e arrotonda separatamente per aliquota",()=>{
 expect(ripartoIva(100,{basi:{10:"30,50",22:"69.50"}})).toBe(18.34);
 expect(ripartoIva(100,{basi:{10:"30",22:"69"}})).toBeNull();
 expect(ripartoIva(100,{basi:{10:"30",23:"70"}})).toBeNull();
 expect(ripartoIva(100,{basi:{10:"100",22:""}})).toBeNull();
});
it("tiene il saldo indicato separato dal lordo e dagli acconti",()=>{
 const r=leggi("test.pdf","abc","Totale da pagare 200.00 LEI / 40.12 EURO");
 expect(r.saldoIndicato).toBe("40,12");
 expect(r.importo).toBe("");
 expect(r.pagato).toBeUndefined();
 expect(leggi("test.pdf","abc","Totale da 31,53 EUR").saldoIndicato).toBe("31,53");
});
it("riconosce gli anticipi bilingui e sospende totali ripetuti o nulli",()=>{
 for(const t of ["Totale da pagare 200 LEI / 40.12 EURO","Totale da pagare LEI / 200 40.12 EURO"]){
   const r=leggi("test.pdf","abc","Avans Acconto "+t);
   expect(r.possibileAcconto).toBe(true);
   expect(r.saldoIndicato).toBe("40,12");
   expect(leggi("test.pdf","abc",t+" "+t).saldoIndicato).toBeUndefined();
   expect(leggi("test.pdf","abc",t.replace("200","0")).saldoIndicato).toBeUndefined();
 }
});
