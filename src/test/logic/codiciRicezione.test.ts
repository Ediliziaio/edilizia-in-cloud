import { it, expect, vi } from "vitest";
import { propostaConferma } from "@/lib/ddt/propostaConferma";
import { preparaCarico } from "@/lib/ddt/caricoAlSalvataggio";
import { pianoBolla } from "@/lib/ddt/confermaInBlocco";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const r = { id:"r", descrizione:"Malta chiara", codice_articolo:" X-01 ", unita_misura:"pz", quantita:2 };
const a = { id:"a", name:"Legante", warehouse_id:"w", internal_code:"INT", codice:"INT", barcode:null as string | null, unita_misura:"pz" };
const codici = new Map([["r",{ id:"r", codice_articolo:"x-01", stock_id:"a" }]]);
const base = { righe:[r], codici, articoliStock:[a], articoliCommessa:[] as never[], destinazione:()=>"magazzino" as const, luogo:()=>"w" };
const carico = { righe:[r], codici, warehouseId:"w", articoli:[a], giaConsegnate:new Set<string>(), odaSullaBolla:false };
it("riconosce una riga di fattura o DDT anche con nome e codice interno diversi",()=>{
  expect(propostaConferma(base).r.articolo).toBe("a");
  expect(preparaCarico(carico).invio[0].stock_item_id).toBe("a");
  expect(pianoBolla({...base, bolla:{ id:"d", supplier_id:"f", company_id:"c", numero_ddt:"1", destinazione:"magazzino", warehouse_id:"w",order_id:null,purchase_order_id:null },
    righe:[{...r,ddt_ricezione_id:"d"}],gia:new Map()}).invio[0].stock_item_id).toBe("a");
});
it("senza collegamento non riusa il codice di un altro fornitore",()=>{
  expect(preparaCarico({...carico,codici:new Map()}).invio).toEqual([]);
  expect(propostaConferma({...base,codici:new Map()}).r.articolo).not.toBe("a");
});
it("una collisione con un barcode, il deposito sbagliato o una riga modificata richiedono verifica",()=>{
  const b={...a,id:"b",barcode:"X-01"};
  expect(propostaConferma({...base,articoliStock:[a,b]}).r.motivo).toBe("codice_da_verificare");
  expect(propostaConferma({...base,luogo:()=>"altro"}).r.articolo).toBeUndefined();
  expect(preparaCarico({...carico,articoli:[a,b]}).invio).toEqual([]);
  expect(preparaCarico({...carico,righe:[{...r,codice_articolo:"altra"}]}).invio).toEqual([]);
});
it("mantiene le verifiche di unità, servizi, matricole e consegne precedenti",()=>{
  expect(propostaConferma({...base,righe:[{...r,unita_misura:"kg"}]}).r.motivo).toBe("unita_diversa");
  expect(propostaConferma({...base,righe:[{...r,descrizione:"Trasporto"}]}).r.tipo).toBe("servizio");
  expect(preparaCarico({...carico,articoli:[{...a,tracking_mode:"serialized"}]}).invio).toEqual([]);
  expect(preparaCarico({...carico,giaConsegnate:new Set(["r"])}).invio).toEqual([]);
});
it("se il codice è collegato alla scheda di un altro deposito valgono le regole ordinarie di questo",()=>{
  const qui={...a,id:"q",warehouse_id:"w2",internal_code:"X-01",codice:"X-01"};
  expect(propostaConferma({...base,luogo:()=>"w2",articoliStock:[a,qui]}).r.articolo).toBe("q");
  expect(preparaCarico({...carico,warehouseId:"w2",articoli:[qui]}).invio[0].stock_item_id).toBe("q");
  expect(preparaCarico({...carico,warehouseId:"w2",articoli:[qui,{...qui,id:"z"}]}).invio).toEqual([]);
});
