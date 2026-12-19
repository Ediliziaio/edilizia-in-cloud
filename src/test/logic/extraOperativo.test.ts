import {expect,it} from "vitest";
import {costoExtra,slittamentoExtra,vociPerDitta} from "@/lib/orders/extraOperativo";
import {emptyVariationDraft} from "@/lib/orders/variationDraft";
it("salta chiusure, rispetta il sabato e rifiuta settimane vuote",()=>{
  const chiuse=new Set(["2026-12-25","2026-12-26","2026-12-28"]);
  expect(slittamentoExtra("2026-12-24",1,[1,2,3,4,5,6],chiuse)).toBe("2026-12-29");
  expect(slittamentoExtra("2026-12-18",1,[1,2,3,4,5,6],chiuse)).toBe("2026-12-19");
  expect(slittamentoExtra("2026-12-18",1,[],chiuse)).toBeNull();
});
const riga={id:"a",description:"Intonaco",quantity:"12,5",unit:"mq",price:"888",cost:"12,10"};
it("nessun margine da costi parziali",()=>{
  expect(costoExtra([riga])).toBe(151.25);
  expect(costoExtra([riga,{...riga,cost:""}])).toBeNull();
});
it("chiede il totale a corpo senza prezzi o note interne",()=>{
  const righe=vociPerDitta({...emptyVariationDraft(),title:"Extra",pricing:"voci",internalNotes:"segreto",lines:[riga]});
  expect(righe[0]).toMatchObject({quantita:1,unita:"a corpo",descrizione:"Intonaco · 12,5 mq"});
  expect(JSON.stringify(righe)).not.toMatch(/888|12,10|segreto/);
});
