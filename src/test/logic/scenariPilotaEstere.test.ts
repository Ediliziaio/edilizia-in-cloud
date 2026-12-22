import {expect,it} from "vitest";
import {proposta,type Originale,type Scelta} from "@/lib/fatturazione/estere";

const f:Originale={id:"test",updated_at:"2024-12-30",cedente_ragione_sociale:"Demo",
 cedente_paese:"PL",cedente_piva:"1234567890",numero_fattura:"0001",tipo_documento:"TD01",
 data_fattura:"2024-12-30",imponibile_totale:80,totale_documento:80,iva_totale:0};
const s:Scelta={ordinaria:true,aliquota:"22",operazione:"servizi",ricezione:"2024-12-31",data:"2025-01-02"};
it("servizio IE 80 euro, ricezione dicembre e bozza gennaio",()=>{
 expect(proposta({...f,cedente_paese:"IE"},s)).toMatchObject({td:"TD17",termine:"2025-01-15"});
});
it("servizio USA, data di effettuazione distinta",()=>{
 expect(proposta({...f,cedente_paese:"US"},{...s,ricezione:"2025-01-02",effettuazione:"2024-12-30"})).toMatchObject({td:"TD17",termine:"2025-01-15"});
});
it.each([["spediti","TD18"],["italia","TD19"],["dubbio",""],["dogana",""]] as const)("stesso fornitore, scelta %s",(operazione,td)=>{
 expect(proposta(f,{...s,operazione}).td).toBe(td);
});
it.each([{tipo_documento:"TD04"},{iva_totale:10},{cedente_paese:""},{riepilogo_iva:[{},{}]},{detraibilita_percentuale:50},{cedente_paese:"US"}])("revisione %o",patch=>{
 expect(proposta({...f,...patch},s).td).toBe("");
});
it.each([{ricezione:""},{ordinaria:false},{data:"2025-02-30"}])("blocco %o",patch=>{
 expect(proposta(f,{...s,...patch}).td).toBe("");
});
it("effettuazione dopo ricezione, come nella RPC",()=>{
 expect(proposta({...f,cedente_paese:"US"},{...s,effettuazione:"2025-01-01"}).td).toBe("");
});
import {chiavePreferenza,suggerimento,promemoria} from "@/lib/fatturazione/preferenzeEstere";
it("separa le preferenze per operatore, azienda e natura",()=>{
 const k=chiavePreferenza("azienda1.utente1",f,s);
 expect(k).not.toBe(chiavePreferenza("azienda2.utente1",f,s));
 expect(k).not.toBe(chiavePreferenza("azienda1.utente2",f,s));
 expect(k).not.toBe(chiavePreferenza("azienda1.utente1",f,{...s,operazione:"italia"}));
 localStorage.setItem(k,JSON.stringify({aliquota:"22",scade:Date.now()-1}));
 expect(suggerimento(k)).toBeUndefined();
});
it("promemoria tra dicembre e gennaio",()=>{
 expect(promemoria(["2025-01-15","","2024-12-15"],"2025-01-01")).toEqual({passati:1,prossimo:"2025-01-15",totale:2});
});
