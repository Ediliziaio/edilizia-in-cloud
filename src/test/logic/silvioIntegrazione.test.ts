import { expect, it } from "vitest";
import { suggerimentiPagina } from "@/lib/silvio/contestoVisivo";
import { riepilogoAI } from "@/lib/silvio/statisticheSupporto";
import { comandoLocale } from "@/lib/silvio/comandiLocali";

it("propone solo voci verificate nella stessa sezione, prima la più precisa", () => {
  const voci = ["/azienda/ordini", "/azienda/ordini/:id", "/azienda/ordini-altro", "/azienda/ordini/123"]
    .map((percorso,i) => ({ percorso, titolo:"Esempio", id:String(i), verificata:i!==3, blocco:1 }));
  expect(suggerimentiPagina("/azienda/ordini/123?tab=contatti", voci).map(g=>g.id)).toEqual(["1","0"]);
  expect(suggerimentiPagina("/admin/ordini", voci)).toEqual([]);
});

it("non esegue automazioni e verifica il permesso prima di proporre la pagina", () => {
  expect(comandoLocale("apri automazioni", {})).toBeNull();
  expect(comandoLocale("apri le automazioni", {automazioni:true})?.url).toBe("/azienda/automazioni");
  expect(comandoLocale("avvia le automazioni", {automazioni:true})).toBeNull();
});

it("distingue gli esiti e i costi non registrati", () => {
  expect(riepilogoAI([{status:"success",cost_usd:"0.015"},{status:"failed",cost_usd:null}]))
    .toEqual({richieste:2,anomalie:1,costo:0.015,mancanti:1});
});
