import { describe, expect, it } from "vitest";
import { modelli, misura } from "@/lib/preventivi/modelliLavoro";
// @ts-expect-error Bundle JavaScript per Deno generato dal computo
import { nomiComputi, righeComputo } from "../../../supabase/functions/platform-mcp/modelliVendita.mjs";
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { createFullFvTemplate, isFullFvModuleId } from "@/lib/moduli-vendita/fullFvModules";
// @ts-expect-error Bundle JavaScript per Deno generato dai sorgenti del wizard
import { catalogoInterventi, chiaveModello, modelloSincronizzato, preparaIntervento } from "../../../supabase/functions/platform-mcp/modelliVendita.mjs";

describe("Libreria condivisa con MCP", () => {
  it("include ogni intervento del gestionale con chiave univoca", () => {
    const attesi=SALES_AREAS.flatMap(area=>area.interventions.map(i=>({
      chiave:area.id+"/"+i.id,modulo:area.sourceModule,area:area.title,id:i.id,nome:i.title,descrizione:i.summary,dati:i.fields,
    })));
    expect(catalogoInterventi).toEqual(attesi);
    expect(new Set(attesi.map(i=>i.chiave)).size).toBe(attesi.length);
    expect(new Set(attesi.map(i=>chiaveModello(i,"demo"))).size).toBe(attesi.length);
  });
  it("rilegge ogni copia col validatore del rispettivo editor, senza scambiare azienda o modello", () => {
    for(const i of catalogoInterventi){
      const template=i.modulo==="fotovoltaico" && isFullFvModuleId(i.id)
        ?createFullFvTemplate({} as Parameters<typeof createFullFvTemplate>[0],"demo",i.id)
        :preparaIntervento(i.chiave,"demo",{}).snapshot.template;
      const copia={version:1,savedAt:new Date().toISOString(),companyId:"demo",moduleId:i.id,template};
      const salvato=modelloSincronizzato(i.modulo,"demo",i.id,copia);
      expect(salvato.pdf_blocchi.modulo_intervento,i.chiave).toBe(i.id);
      expect(()=>modelloSincronizzato(i.modulo,"altro",i.id,copia)).toThrow();
    }
  },30000);
});

describe("Modelli di lavoro e quantità",()=>{
  it("applica per ogni lavorazione le formule del preventivatore e non esporta i costi",()=>{
    const misure={lunghezza:4,larghezza:3,altezza:3,rivestimento:2,aperture:0,vaniRivestiti:0,sfrido:0};
    expect(nomiComputi).toEqual(modelli.map(m=>m.nome));
    for(const m of modelli){
      const righe=righeComputo(m.nome,undefined,misure);
      expect(righe.map((r:{quantita:number})=>r.quantita)).toEqual(m.righe.map(r=>misura(misure,r)));
      expect(righe.every((r:Record<string,unknown>)=>!("materiali" in r || "costo" in r || "risorse" in r))).toBe(true);
    }
    const aziendale={misure,righe:[{...modelli[0].righe[0],nome:"Pavimento",regola:"piano",vendita:50,venditaAziendale:55}]};
    expect(righeComputo("Personalizzato",aziendale,misure)[0]).toMatchObject({quantita:12,prezzo_vendita_salvato:50,prezzo_listino_archiviato:55});
    expect(()=>righeComputo("Personalizzato",aziendale,{...misure,altezza:0})).toThrow();
    expect(()=>righeComputo("Bagno Standard",{righe:[]},misure)).toThrow();
  });
});
