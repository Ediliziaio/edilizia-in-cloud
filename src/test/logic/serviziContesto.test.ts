import {describe,expect,it,vi} from "vitest";
import {compila,type Contesto} from "@/modules/servizi/Contesto";
import {eventi,posizione,riferimento,collegamentoDa} from "@/modules/servizi/posizioni";
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
const esempio:Contesto={servizio:"enea",voce:"Serramenti e infissi",titolo:"Avvia",evento:"auto_enea",fonte:"c3410000-0000-4000-8000-000000000003",luogo:"Villa, Roma",fine:"2026-12-28"};
describe("Suggerimenti aziendali",()=>{
 it("lascia la segnalazione commerciale sul margine alle viste di insieme",()=>{
   expect(eventi.lavoro).not.toContain("auto_margine");
   expect(eventi.lavoro).toContain("auto_enea");
   expect(eventi.gestione).toContain("auto_margine");
   expect(eventi.cantieri).toContain("auto_margine");
 });
 it.each([["ordini/nuovo","","nuovo_lavoro"],["ordini","?tab=acquisto","acquisti"],["documenti","?tab=incassi","incassi"],["marketing/contatti","","contatti"],["manodopera","?tab=subappaltatori","subappaltatori"],["marketing/social","","social"],["ordini/"+esempio.fonte,"","lavoro"]])("riconosce %s %s",(path,search,expected)=>expect(posizione("/azienda/"+path,search)).toBe(expected));
 it("mantiene solo il riferimento nell'indirizzo",()=>{
 const link=collegamentoDa(esempio,esempio.evento,esempio.fonte);
 expect(link.url).not.toContain("Villa");
 expect(riferimento("lavoro","/azienda/ordini/"+esempio.fonte)).toBe(esempio.fonte);
 expect(riferimento("cantieri","/azienda/ordini/nuovo")).toBeUndefined();
 expect(compila(esempio)).toEqual({"Fine lavori":esempio.fine});
 });
 it("separa valori interni e parametri di prova",()=>{
 expect(compila({...esempio,servizio:"visure",luogo:undefined,iva:"00000000000",fornitore:"Demo"})).toEqual({Impresa:"Demo","P. IVA di riferimento":"00000000000"});
 expect(compila({...esempio,servizio:"incassi",motivo:"Scaduto",nota:"Importo"})).toEqual({Dettagli:"Scaduto · Importo"});
 expect(compila(null)).toEqual({});
 });
});
