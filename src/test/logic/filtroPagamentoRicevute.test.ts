import { expect, it } from "vitest";
import { corrispondePagamento, filtroPagamento } from "@/lib/fatturazione/filtroPagamentoRicevute";
const f = { tipo_documento: "TD01", totale_documento: 100 };
const saldo = { id:"x", dovuto:100, pagato:0, residuo:100, iva_split:0, pagata_il:null as string|null,
  data_saldo:null as string|null, rate_pagate:0, rate_totali:1, stornata:false };
it.each([0, 40, 99.99, 100])("residuo su 100 con %s versati", pagato=>{
  const s = {...saldo,pagato,residuo:100-pagato};
  expect(corrispondePagamento("da_pagare",f,s)).toBe(pagato<100);
  expect(corrispondePagamento("parziali",f,s)).toBe(pagato>0 && pagato<100);
  expect(corrispondePagamento("pagate",f,s)).toBe(pagato===100);
  expect(corrispondePagamento("insolute",f,s)).toBe(pagato===0);
});
it.each(["TD04","TD08","TD17","TD19"])("esclude %s",tipo_documento=>{
  expect(corrispondePagamento("da_pagare",{...f,tipo_documento},saldo)).toBe(false);
});
it("separa anomalie, storni e rifiuti",()=>{
  expect(corrispondePagamento("verifica",f)).toBe(true);
  expect(corrispondePagamento("pagate",f)).toBe(false);
  expect(corrispondePagamento("verifica",f,{...saldo,segnata_non_registrata:100})).toBe(true);
  expect(corrispondePagamento("stornate",f,{...saldo,stornata:true})).toBe(true);
  expect(corrispondePagamento("da_pagare",{...f,stato:"rifiutata"},saldo)).toBe(false);
  expect(filtroPagamento("sconosciuto")).toBe("all");
});
it("un pagamento segnato senza scrittura resta tra le aperte con verifica",()=>{
  const dubbio={...saldo,pagata_il:"2026-03-01",segnata_non_registrata:100};
  expect(corrispondePagamento("da_pagare",f,dubbio)).toBe(true);
  expect(corrispondePagamento("pagate",f,dubbio)).toBe(false);
  expect(corrispondePagamento("verifica",f,dubbio)).toBe(true);
});
it.each(["scartata","annullata"])("esclude lo stato %s",stato=>{
  expect(corrispondePagamento("da_pagare",{...f,stato},saldo)).toBe(false);
});
it("solo un saldo confermato con versamento risulta pagato",()=>{
  expect(corrispondePagamento("pagate",f,{...saldo,residuo:0})).toBe(false);
  expect(corrispondePagamento("pagate",f,{...saldo,residuo:0,pagato:100,rate_pagate:1})).toBe(true);
  expect(corrispondePagamento("verifica",f,{...saldo,residuo:null})).toBe(true);
});
