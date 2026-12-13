import { describe, expect, it } from "vitest";
import { riepilogoFatturaDdt } from "@/lib/fatturazione/fatturaDaDdtMultipli";
import { controlliFatturaSdi } from "../../../supabase/functions/_shared/controlliFatturaSdi";
import { generateXML } from "../../../supabase/functions/_shared/generateXML";
import { datiCopiaDocumento } from "@/lib/fatturazione/duplicaDocumento";
import { erroriXsd } from "../helpers/validaXsdFatturaPa";
import type { DocumentoFiscale, RigaDocumento } from "@/types/fatturazione";

const riga: RigaDocumento = {id:"r",numero_linea:1,descrizione:"Tubo",quantita:12.5,unita_misura:"m",prezzo_unitario:8.1,aliquota_iva:"22",imponibile:0,imposta:0,totale_riga:0};
const ddt = (patch: Partial<DocumentoFiscale> = {}) => ({id:"d1",company_id:"c1",tipo:"ddt",stato:"emessa",numero:"DDT-15",data_emissione:"2026-12-01",anagrafica_id:"cliente",cliente_snapshot:{ragione_sociale:"Cliente QA",partita_iva:"00000000000"},ddt_causale_trasporto:"Vendita",righe:[riga],...patch}) as DocumentoFiscale;
describe("Riepilogo fattura da più DDT", () => {
  it("conserva decimali, origine, due consegne e IVA arrotondata per gruppo", () => {
    const result = riepilogoFatturaDdt([ddt(),ddt({id:"d2",numero:"DDT-18",data_emissione:"2026-12-09",ddt_indirizzo_consegna:{comune:"Altro"}})],"fattura_riepilogativa");
    expect(result.errori).toEqual([]);expect(result.righe.map(r=>r.origine_ddt_id)).toEqual(["d1","d2"]);
    expect(result.totali.imponibile_totale).toBe(202.5);expect(result.totali.iva_totale).toBe(44.55);expect(result.totali.totale_documento).toBe(247.05);
  });
  it.each([{anagrafica_id:"altro"},{cliente_snapshot:{partita_iva:"11111111111"}},{company_id:"altra"},{stato:"bozza"},{stato:"annullata"},{ddt_causale_trasporto:"reso"},{ddt_causale_trasporto:"trasferimento_cantiere"},{righe:[]}] as Partial<DocumentoFiscale>[])("spiega la selezione incompatibile: %j", patch => {
    expect(riepilogoFatturaDdt([ddt(),ddt({id:"d2",...patch})],"fattura_riepilogativa").errori.length).toBeGreaterThan(0);
  });
  it("suggerisce separazione per mese senza inventare la data", () => {
    const docs=[ddt(),ddt({id:"d2",data_emissione:"2026-11-01"})];
    expect(riepilogoFatturaDdt(docs,"fattura_riepilogativa").errori).toContain("Per la fattura differita seleziona DDT dello stesso mese.");
    expect(riepilogoFatturaDdt(docs,"fattura").errori).toEqual([]);
  });
  it("mantiene distinto il prezzo mancante dallo zero confermato", () => {
    const result=riepilogoFatturaDdt([ddt({righe:[{...riga,prezzo_unitario:0,prezzo_da_definire:true},{...riga,id:"zero",prezzo_unitario:0}]})],"fattura");
    expect(result.mancanti).toBe(1);expect(result.errori).toEqual([]);expect(result.avvisi.join(" ")).toContain("totale è parziale");
    expect(controlliFatturaSdi({tipo:"fattura",righe:result.righe}).filter(e=>e.field.endsWith("prezzo_unitario"))).toHaveLength(1);
    expect(controlliFatturaSdi({tipo:"ddt",righe:result.righe}).filter(e=>e.field.endsWith("prezzo_unitario"))).toHaveLength(0);
  });
  it("non sceglie un pagamento tra IBAN diversi", () => {
    const result=riepilogoFatturaDdt([ddt({iban_pagamento:"A"}),ddt({id:"d2",iban_pagamento:"B"})],"fattura");
    expect(result.pagamentiCompatibili).toBe(false);expect(result.avvisi.join(" ")).toContain("Condizioni di pagamento diverse");
  });
  it.each([{sconto_globale_percentuale:10,netto:27,iva:3.78},{sconto_globale_valore:2.33,netto:27.67,iva:3.88}])("ripartisce gli sconti senza perdere centesimi: %j", ({netto,iva,...patch}) => {
    const source=ddt({...patch,righe:[{...riga,quantita:1,prezzo_unitario:10},{...riga,id:"b",quantita:1,prezzo_unitario:20,aliquota_iva:"10"}]});
    const before=structuredClone(source),result=riepilogoFatturaDdt([source],"fattura");
    expect(result.totali.imponibile_totale).toBe(netto);expect(result.totali.iva_totale).toBe(iva);expect(source).toEqual(before);
  });
  it("con commesse diverse conserva la provenienza e richiede quote esplicite", () => {
    const result=riepilogoFatturaDdt([ddt({ordine_id:"o1"}),ddt({id:"d2",ordine_id:"o2"})],"fattura");
    expect(result.righe.map(r=>r.origine_ordine_id)).toEqual(["o1","o2"]);expect(result.avvisi.join(" ")).toContain("quote economiche");
  });
});

it("duplicare un documento non riprenota i DDT originali", () => {
  const source=ddt({righe:[{...riga,origine_ddt_id:"origine",origine_ddt_riga:1,origine_ddt_quantita:12.5,origine_ordine_id:"o"}]});
  const clone=datiCopiaDocumento(source);
  expect(clone.righe?.[0]).not.toHaveProperty("origine_ddt_id");expect(clone.righe?.[0]).not.toHaveProperty("origine_ordine_id");expect(clone.righe?.[0].quantita).toBe(12.5);
});

describe("XML con riferimenti DDT strutturati", () => {
  const azienda={ragione_sociale:"AZIENDA QA",partita_iva:"00000000000",codice_fiscale:"00000000000",regime_fiscale:"RF01",indirizzo_via:"Via QA 1",indirizzo_cap:"00100",indirizzo_comune:"Roma",indirizzo_provincia:"RM",indirizzo_nazione:"IT"};
  it("ricalcola le linee dopo riordino, mantiene tutti i DDT e non duplica righe", () => {
    const result=riepilogoFatturaDdt([ddt(),ddt({id:"d2",numero:"DDT-18"})],"fattura_riepilogativa");
    const xml=generateXML({tipo:"fattura_riepilogativa",numero:"FT-1",data_emissione:"2026-12-03",cliente_snapshot:{...azienda,codice_sdi:"0000000"},...result.totali,righe:[result.righe[1],result.righe[0]],riferimenti_ddt:[{id_ddt:"d1",numero:"DDT-15",data:"2026-12-01",RiferimentoNumeroLinea:[1]},{id_ddt:"d2",numero:"DDT-18",data:"2026-12-01",RiferimentoNumeroLinea:[2]}]},azienda);
    expect(xml).toContain("<TipoDocumento>TD24</TipoDocumento>");
    expect(erroriXsd(xml)).toEqual([]);
    expect(xml).toContain("<DatiDDT><NumeroDDT>DDT-15</NumeroDDT><DataDDT>2026-12-01</DataDDT><RiferimentoNumeroLinea>2</RiferimentoNumeroLinea></DatiDDT>");
    expect(xml).toContain("<DatiDDT><NumeroDDT>DDT-18</NumeroDDT><DataDDT>2026-12-01</DataDDT><RiferimentoNumeroLinea>1</RiferimentoNumeroLinea></DatiDDT>");
    expect(xml.match(/<DettaglioLinee>/g)).toHaveLength(2);
  });
  it("continua a leggere i vecchi riferimenti privi di identificatore", () => {
    const xml=generateXML({tipo:"fattura",numero:"FT-1",data_emissione:"2026-12-03",cliente_snapshot:azienda,...riepilogoFatturaDdt([ddt()],"fattura").totali,righe:riepilogoFatturaDdt([ddt()],"fattura").righe,riferimenti_ddt:[{NumeroDDT:"DDT-OLD",DataDDT:"2026-12-01"}]},azienda);
    expect(erroriXsd(xml)).toEqual([]);
    expect(xml).toContain("<DatiDDT><NumeroDDT>DDT-OLD</NumeroDDT><DataDDT>2026-12-01</DataDDT></DatiDDT>");
  });
});
