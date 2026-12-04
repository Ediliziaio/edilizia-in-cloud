import { expect, it } from "vitest";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { generateXML } from "../../../supabase/functions/_shared/generateXML";
import { erroriFatturaRiferimento } from "../../../supabase/functions/_shared/fatturaRiferimento";
import { vociRiferimenti } from "../../../supabase/functions/_shared/documentoFiscaleVista";
import { erroriXsd } from "../helpers/validaXsdFatturaPa";
import { buildSavePayload, editorReducer } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { validateDocumento } from "@/lib/fatturazione/calcoli";
const azienda={ragione_sociale:"IMPRESA PROVA S.R.L.",partita_iva:"01234567897",codice_fiscale:"01234567897",indirizzo_via:"Via Roma",indirizzo_numero_civico:"1",indirizzo_cap:"33170",indirizzo_comune:"Pordenone",indirizzo_provincia:"PN",indirizzo_nazione:"IT",regime_fiscale:"RF01",codice_sdi:"KRRH6B9"};
const base={tipo:"nota_credito",numero:"NC-2026-0001",data_emissione:"2026-12-01",cliente_snapshot:{tipo_cliente:"B2B",ragione_sociale:"CLIENTE PROVA",partita_iva:"01234567897",codice_sdi:"M5UXCR1",indirizzo_via:"Via Verdi",indirizzo_cap:"33080",indirizzo_comune:"Prata",indirizzo_provincia:"PN",indirizzo_nazione:"IT"},righe:[{numero_linea:1,descrizione:"Storno parziale",quantita:1,unita_misura:"cad",prezzo_unitario:100,aliquota_iva:22,imponibile:100,imposta:22,totale_riga:122}],riepilogo_iva:[{aliquota_iva:22,imponibile:100,imposta:22,esigibilita:"I"}],totale_documento:122,totale_da_pagare:122};
for(const fonte of ["native","importate","manuale"] as const)it(`riferimento ${fonte}: numero e data passano dal payload all'XML e al PDF`,()=>{
 const rif={fonte,numero:"FT/000123-A",data:"2026-10-10",...(fonte!=="manuale"?{id:"00000000-0000-4000-8000-000000000001"}:{})};
 const state=editorReducer({...base,id:"nota"} as never,{type:"SET_FATTURA_RIFERIMENTO",riferimento:rif});
 expect(buildSavePayload(state).fattura_riferimento).toEqual(rif);
 expect(buildSavePayload(state).documento_correlato_id).toBe(fonte==="native"?rif.id:null);
 const doc={...base,fattura_riferimento:rif};const xml=generateXML(doc,azienda,"NC0001");
 const parsed=new DOMParser().parseFromString(xml,"application/xml");
 expect(parsed.querySelector("DatiFattureCollegate > IdDocumento")?.textContent).toBe(rif.numero);
 expect(parsed.querySelector("DatiFattureCollegate > Data")?.textContent).toBe(rif.data);
 expect(parsed.querySelector("DatiGeneraliDocumento > Data")?.textContent).toBe("2026-12-01");
 expect(erroriXsd(xml)).toEqual([]);
 expect(vociRiferimenti(doc)).toContainEqual({etichetta:"Fattura di riferimento",valore:"FT/000123-A del 10/10/2026"});
 if(process.env.FATTURAPA_XSD){
  const dir=resolve("output/sette-correzioni");mkdirSync(dir,{recursive:true});const file=resolve(dir,`nota-credito-${fonte}.xml`);writeFileSync(file,xml);
  execFileSync("xmllint",["--nonet","--noout","--schema",process.env.FATTURAPA_XSD,file],{stdio:"pipe"});
  expect(readFileSync(file,"utf8")).toBe(xml);
 }
});
it("il riferimento manuale elimina il precedente collegamento interno",()=>{
 const state=editorReducer({documento_correlato_id:"vecchia"},{type:"SET_FATTURA_RIFERIMENTO",riferimento:{fonte:"manuale",numero:"EXT/7",data:"2026-10-01"}});
 expect(buildSavePayload(state).documento_correlato_id).toBeNull();
});
it("una nota storica usa il collegamento esistente anche con la nuova colonna vuota",()=>{
 const storica={...base,documento_correlato_id:"fattura-storica",fattura_riferimento:{}};
 expect(validateDocumento(storica as never).filter(e=>e.field==="fattura_riferimento")).toEqual([]);
 expect(validateDocumento({...storica,fattura_riferimento:{fonte:"manuale",numero:"",data:""}} as never).some(e=>e.field==="fattura_riferimento")).toBe(true);
 const xml=generateXML({...base,fattura_riferimento:{},fattura_collegata:{numero:"FT/000007",data:"2026-10-10"}},azienda,"NC0002");
 const parsed=new DOMParser().parseFromString(xml,"application/xml");
 expect(parsed.querySelector("DatiFattureCollegate > IdDocumento")?.textContent).toBe("FT/000007");
 expect(parsed.querySelector("DatiFattureCollegate > Data")?.textContent).toBe("2026-10-10");
 expect(erroriXsd(xml)).toEqual([]);
 expect(()=>generateXML({...base,fattura_riferimento:{}},azienda,"NC0003")).toThrow("numero della fattura originaria");
});
it("rifiuta date impossibili, estremi incompleti e data successiva alla nota",()=>{
 for(const rif of [{numero:"123",data:"2026-02-30"},{numero:"",data:"2026-10-01"},{numero:"123",data:""},{numero:"123",data:"2026-12-02"}])expect(erroriFatturaRiferimento(rif,"2026-12-01").length).toBeGreaterThan(0);
});
