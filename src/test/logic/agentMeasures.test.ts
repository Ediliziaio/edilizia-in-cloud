import {expect,it} from "vitest";
import {andamentoOperazioni,giorniAI,periodoOperazioniAI,documentiNumero,importoAI,movimentoAI,riepilogoAI,tassoAI} from "@/lib/agentMeasures";
it("usa il verso del saldo e conserva i piccoli consumi",()=>{
  expect(movimentoAI(100,99.9998)).toBe(-0.0002);
  expect(importoAI(-0.0002,true)).toContain("-0,0002");
  expect(movimentoAI(null,100)).toBeNull();
});
it("separa accrediti e addebiti della pagina e rileva discontinuità",()=>{
  const righe=[{saldo_prima:9,saldo_dopo:14},{saldo_prima:10,saldo_dopo:9}];
  expect(riepilogoAI(righe)).toEqual({inizio:10,fine:14,entrate:5,uscite:1,continuo:true});
  expect(riepilogoAI(righe.reverse())?.continuo).toBe(false);
});
it("distingue nessuna chiamata da zero completate",()=>{
  expect(tassoAI(0,0)).toBe("—");
  expect(tassoAI(0,3)).toBe("0%");
  expect(tassoAI(1,3)).toBe("33%");
});

it("quadra gli estremi anche sotto il milionesimo",()=>{
 const r=riepilogoAI([{saldo_prima:12.0000006,saldo_dopo:12.0000002},{saldo_prima:12.0000014,saldo_dopo:12.0000006}]);
 expect(r?.uscite).toBe(0.000001);
});
it("non duplica lo stesso ticket citato più volte",()=>{
 const ticket={linked_record_id:"1",linked_record_type:"tickets"};
 expect(documentiNumero([ticket,ticket,{...ticket,linked_record_id:null}])).toEqual([{tipo:"tickets",totale:1}]);
});

it("combina chiamate e chat e conserva i giorni vuoti al cambio dell'ora",()=>{
  const righe=giorniAI([{data:"2026-03-28",count:3}],[{data:"2026-03-30",count:5}],2,new Date("2026-03-29T22:10:00Z"));
  expect(righe.map(r=>[r.data,r.totale])).toEqual([["2026-03-28",3],["2026-03-29",0],["2026-03-30",5]]);
});
it("include oggi una sola volta nelle sette date di consumo",()=>{
  expect(periodoOperazioniAI(new Date("2026-01-03T22:00:00Z"),7)).toEqual({inizio:"2025-12-28",fine:"2026-01-03"});
});

it("separa periodi adiacenti e filtra insieme importi e operazioni",()=>{
  const righe=[
    {day:"2026-02-28",task_kind:"bot",n_calls:4,total_spent_eur:2},
    {day:"2026-03-01",task_kind:"bot",n_calls:3,total_spent_eur:0.03},
    {day:"2026-03-01",task_kind:"email",n_calls:2,total_spent_eur:1},
  ];
  const r=andamentoOperazioni(righe,"2026-03-07",7,"bot");
  expect(r.corrente).toHaveLength(7);
  expect(r.prima).toEqual({operazioni:4,spesa:2});
  expect(r.totale).toEqual({operazioni:3,spesa:0.03});
  expect(r.corrente[6].operazioni).toBe(0);
  expect(andamentoOperazioni(righe,"2026-03-07",7,null).totale).toEqual({operazioni:5,spesa:1.03});
});
