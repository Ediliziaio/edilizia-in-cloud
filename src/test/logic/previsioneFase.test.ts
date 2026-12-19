import { expect, it } from "vitest";
import { previsioneFase } from "@/lib/orders/previsioneFase";
import { calendarioCantiere } from "@/lib/orders/sottofasi";
import { datePerFasi } from "@/lib/orders/pianoDalCronoprogramma";
const lav = calendarioCantiere({sabato:false,chiusure:new Set(["2026-12-25"])});
const fase = {stato:"in_corso",realeInizio:"2026-12-23",previstoFine:"2026-12-28",avanzamento:50,dateIncoerenti:false} as const;
it("salta Natale e il fine settimana anche nel piano del computo",()=>{
  expect(datePerFasi([{nome:"Posa",giornoInizio:1,giorni:8}],"2026-12-16",lav)[0].fine).toBe("2026-12-28");
});
it("calcola la fine dal ritmo osservato",()=>{
  expect(previsioneFase(fase,"2026-12-24",lav)).toEqual({fine:"2026-12-29",restanti:2,trascorsi:2,scarto:1});
});
it("evita proiezioni con dati insufficienti o incoerenti",()=>{
  for (const patch of [{avanzamento:0},{avanzamento:100},{realeInizio:null},{dateIncoerenti:true},{realeInizio:"2026-12-24"}])
    expect(previsioneFase({...fase,...patch},"2026-12-24",lav)).toBeNull();
});
