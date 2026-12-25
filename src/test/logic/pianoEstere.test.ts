import {it,expect} from "vitest";
import {leggi} from "@/lib/fatturazione/verificaEstere";
import td17 from "../../../scripts/estere/TD17.xml?raw";
import td18 from "../../../scripts/estere/TD18.xml?raw";
import td19 from "../../../scripts/estere/TD19.xml?raw";
const esempi:Record<string,string>={TD17:td17,TD18:td18,TD19:td19};
it.each(["TD17","TD18","TD19"])("segnala %s di ritorno nel lotto",tipo=>{
 const xml=esempi[tipo];
 expect(leggi("test.xml","x",xml).stato).toContain("non registrare");
});
it.each(["Google Ireland","Amazon Web Services"])("mantiene gli zeri del numero %s",nome=>{
 const r=leggi("prova.pdf","x",nome+" Invoice number: 0000123 USD");
 expect([r.numero,r.valuta,r.stato]).toEqual(["0000123","USD","Verificare fornitore e acquisto"]);
});
it("non deduce la natura da un marchio",()=>{
 expect(leggi("x.pdf","x","Amazon Web Services Credit note 001").stato).toContain("Rettifica");
});
import {vi} from "vitest";
import {salvaFatturaRicevuta} from "../../../supabase/functions/_shared/salvaFatturaRicevuta";
it.each(["TD17","TD18","TD19"])("percorso provider demo, %s non scrive neppure su storage",async tipo=>{
 const companyId="demo";
 vi.stubGlobal("Deno",{env:{get:(key:string)=>key==="SUPABASE_URL"?"http://127.0.0.1:54321":companyId}});
 try{
  const risultato=await salvaFatturaRicevuta(new Proxy({},{get(){throw Error("Accesso al backend")}}),{
    companyId,xml:esempi[tipo],
    letta:{tipo_documento:tipo} as Parameters<typeof salvaFatturaRicevuta>[1]["letta"]
  });
  expect(risultato.id).toBeNull();
  expect(risultato.errore).toContain("Nessun costo");
 }finally{vi.unstubAllGlobals()}
});
