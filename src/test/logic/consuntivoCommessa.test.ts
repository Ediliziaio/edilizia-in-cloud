import type { RataCliente, SalCliente } from "@/lib/orders/quadroPagamenti";
import { it, expect } from "vitest";
import { confrontoSal, saldoCassa, ultimoSalConfermato } from "@/lib/orders/consuntivoCommessa";
const sal = (numero_sal:number,importo_totale:number,stato="approvato"): SalCliente =>
  ({id:String(numero_sal),numero_sal,stato,importo_totale,data_emissione:null,rata:null,incassato:null});
it("usa l'ultimo cumulativo confermato anche in rettifica, senza sommare SAL o bozze",()=>{
  expect(ultimoSalConfermato([sal(2,450,"firmato"),sal(1,500),sal(3,700,"bozza")])).toBe(450);
  expect(ultimoSalConfermato([sal(1,500),sal(1,400)])).toBeNull();
  expect(ultimoSalConfermato([sal(1,500,"emesso")])).toBeNull();
});
it("non inventa costi o SAL e mostra una perdita anche con cassa positiva",()=>{
  expect(confrontoSal(null,1804250.85,0)).toBeNull();
  expect(confrontoSal(10,20,null)).toBeNull();
  expect(confrontoSal(10,20,20)).toBeNull();
  expect(confrontoSal(100,150,20)).toEqual({margine:-30,pct:-30});
  expect(saldoCassa(2600698.79,1794660.97)).toBe(806037.82);
});
it("conteggia la rata SAL parziale soltanto con un collegamento univoco",async()=>{
  const {rateSal} = await import("@/lib/orders/consuntivoCommessa");
  const rata: RataCliente = {id:"r",amount:122,is_paid:false,incassato:22,residuo:100,label:null,type:null,paid_date:null,expected_date:null,fattura:null,scaduta:false};
  const link = {id:"1",installment_id:"r"};
  expect(rateSal([sal(1,100)],[link],[rata])).toEqual({incassato:22,residuo:100});
  expect(rateSal([sal(1,100)],[],[rata])).toBeNull();
  expect(rateSal([sal(1,100)],[{...link,installment_id:"altra"},link],[rata])).toBeNull();
  expect(rateSal([sal(1,100)],[link],[rata,rata])).toBeNull();
  expect(rateSal([sal(1,100)],[link],[{...rata,residuo:99.99}])).toBeNull();
  expect(rateSal([sal(1,100)],[link],[{...rata,incassato:-1,residuo:123}])).toBeNull();
  expect(rateSal([sal(1,100),sal(2,200)],[link,{...link,id:"2"}],[rata])).toBeNull();
});

import { pianoQuadrato } from "@/lib/orders/consuntivoCommessa";
it("usa il piano come confronto solo se coincide al centesimo con il netto meno il residuo",()=>{
  const d={fatturato:2259169.87,incassato:2600698.79,residuo:120471.08};
  expect(pianoQuadrato(d,2138698.79)).toBe(true);
  expect(pianoQuadrato(d,2138698.78)).toBe(false);
  expect(pianoQuadrato({...d,residuo:null},2138698.79)).toBe(false);
  expect(pianoQuadrato({...d,incassato:2138698.79},2138698.79)).toBe(false);
});

it("arrotonda una sola volta la quota del periodo, anche a mezzo centesimo", async () => {
  const { quotaSimulata } = await import("@/lib/orders/consuntivoCommessa");
  expect(quotaSimulata(1024.09, 50, 100)).toBe(512.05);
  expect(quotaSimulata(12000, 300, 400)).toBe(9000);
  expect(quotaSimulata(100, 1, 3)).toBe(33.33);
  expect(quotaSimulata(100, 0, 3)).toBe(0);
  expect(quotaSimulata(100, 0, 0)).toBeNaN();
  expect(quotaSimulata(100, 4, 3)).toBeNaN();
});
