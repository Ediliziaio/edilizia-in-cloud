import {expect,it} from "vitest";
import {anteprimaPeriodo} from "@/lib/rendiconti/anteprimaPeriodo";
it("include solo confermate libere, senza doppioni, con i totali per categoria",()=>{
  const r={id:"a",stato:"confermata",sal_id:null as string|null,importo:0.1,categoria:"materiale"};
  expect(anteprimaPeriodo([r,r,{...r,id:"b",importo:0.2},{...r,id:"c",stato:"bozza"},
    {...r,id:"d",sal_id:"sal"},{...r,id:"e",stato:"fatturata"},{...r,id:"f",stato:"annullata"}]))
    .toEqual({confermate:2,bozze:1,importo:0.3,categorie:[{categoria:"materiale",importo:0.3}]});
});

import {notaSconto, senzaNotaSconto} from "@/lib/rendiconti/notaSconto";
it("lo sconto visibile conserva la nota e si può sostituire senza duplicarlo",()=>{
  const nota=notaSconto("Bagno",10,12.5,8.75);
  expect(nota).toContain("12,5%");
  expect(senzaNotaSconto(nota)).toBe("Bagno");
  expect(notaSconto(nota,10,20,8)).not.toContain("12,5%");
  expect(notaSconto("Voce del rapportino",10,20,8)).not.toContain("rapportino");
});
