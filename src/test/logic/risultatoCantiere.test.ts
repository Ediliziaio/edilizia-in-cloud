import { expect, it } from "vitest";
import { risultatoCantiere } from "@/lib/orders/risultatoCantiere";

const base = {ricavi:194652.41,costi:186044.24,rettifica:0,struttura:null as number | null,criterio:"storico" as const,valore:"",ore:960,mesi:3};
it("Studio Ferri: il consuntivo rimane disponibile senza budget o struttura",()=>{
  expect(risultatoCantiere(base)).toEqual({costi:186044.24,diretto:8608.17,quota:null,dopo:null,pct:null});
  expect(risultatoCantiere({...base,rettifica:-4898.16,criterio:"ricavi",valore:"8,00"}))
    .toEqual({costi:181146.08,diretto:13506.33,quota:15572.19,dopo:-2065.86,pct:-1.06});
});
it("non raddoppia la struttura storica né la manodopera",()=>{
  const input={...base,struttura:1800,rettifica:16};
  expect(risultatoCantiere(input)?.dopo).toBe(6792.17);
  expect(risultatoCantiere({...input,criterio:"costi",valore:"10"})?.quota).toBe(18606.02);
  expect(risultatoCantiere({...input,criterio:"ore",valore:"2,50"})?.quota).toBe(2400);
  expect(risultatoCantiere({...input,criterio:"mesi",valore:"800"})?.quota).toBe(2400);
  expect(risultatoCantiere({...input,criterio:"importo",valore:"0"})?.dopo).toBe(8592.17);
});
it("impedisce risultati fittizi con dati ignoti o valori non validi",()=>{
  for (const valore of ["","-2","1.2.3","NaN","1e4"]) expect(risultatoCantiere({...base,criterio:"importo",valore})?.dopo).toBeNull();
  expect(risultatoCantiere({...base,criterio:"ore",ore:null,valore:"22"})?.quota).toBeNull();
  expect(risultatoCantiere({...base,costi:null})).toBeNull();
  expect(risultatoCantiere({...base,ricavi:0})?.diretto).toBeNull();
});

it("prima del primo SAL espone i costi senza inventare ricavi o margini",()=>{
  const senza = {...base, ricavi:null as number|null, costi:758, valore:"8"};
  expect(risultatoCantiere({...senza, criterio:"ricavi"}))
    .toEqual({costi:758,diretto:null,quota:null,dopo:null,pct:null});
  expect(risultatoCantiere({...senza, criterio:"costi",rettifica:2}))
    .toEqual({costi:760,diretto:null,quota:60.8,dopo:null,pct:null});
});
