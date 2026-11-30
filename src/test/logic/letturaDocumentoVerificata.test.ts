import { describe, expect, it, vi } from "vitest";
import { leggiDocumentoVerificato, problemiLetturaDocumento, LetturaDocumentoIncompleta } from "../../../supabase/functions/_shared/letturaDocumentoVerificata";
const documento = () => ({ intestazione: { numero_ddt: "TEST-42", data_ddt: "2026-11-27" }, mittente: { partita_iva: "DE123456789" }, righe_merce: [{ codice_articolo:"A", descrizione:"Sacco cemento", quantita:12.5, unita_misura:"kg" }], lettura:{ completa:true,righe_rilevate:1,pagine_lette:[1] } });
const risposta = (d: unknown, finish_reason = "stop") => ({content:JSON.stringify(d), rawResponse:{choices:[{finish_reason}]},ledgerId:"ledger"});
const estrai = (first: unknown, second?: unknown) => vi.fn().mockResolvedValueOnce(risposta(first)).mockResolvedValueOnce(risposta(second));
describe("rilettura OCR controllata", () => {
 it("non spende una seconda chiamata su un DDT completo, senza prezzi", async () => {
  const leggi=estrai(documento()); const r=await leggiDocumentoVerificato({tipo:"ddt",pagineAttese:1,leggi});
  expect(leggi).toHaveBeenCalledTimes(1);expect(r.dati.revisione).toMatchObject({completa:true,rilettura:false});
 });
 it("corregge solo il campo assente con citazione, scegliendo la pagina indicata", async () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita:null}],evidenze:[{campo:"righe_merce.0.quantita",pagina:2,testo:"Quantità illeggibile"}],lettura:{completa:true,pagine_lette:[1,2]}};
  const leggi=estrai(d,{correzioni:[{campo:"righe_merce.0.quantita",valore:25,fonte:{pagina:2,testo:"25 KG"}},{campo:"intestazione.numero_ddt",valore:"MALE",fonte:{pagina:1,testo:"MALE"}}]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",pagineAttese:2,leggi});
  expect(leggi.mock.calls[1][0]).toMatchObject({modalita:"campi",pagine:[2]});
  expect(r.dati).toMatchObject({righe_merce:[{quantita:25}],intestazione:{numero_ddt:"TEST-42"},revisione:{completa:true}});
 });
 it("non riempie un campo senza fonte né accetta percorsi arbitrari", async () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita:null}]};
  const leggi=estrai(d,{correzioni:[{campo:"righe_merce.0.quantita",valore:25},{campo:"__proto__.inquinato",valore:"si",fonte:{pagina:1,testo:"si"}}]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});
  expect(r.dati).toMatchObject({righe_merce:[{quantita:null}],revisione:{completa:false}});
  expect(({} as Record<string,unknown>).inquinato).toBeUndefined();
 });
 it("una quantità già letta discordante è una proposta e resta invariata", async () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita:12.5,prezzo_unitario_eur:10,importo_eur:250}]};
  const leggi=estrai(d,{correzioni:[{campo:"righe_merce.0.importo_eur",valore:125,fonte:{pagina:1,testo:"125,00"}}]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});
  expect(r.dati).toMatchObject({righe_merce:[{importo_eur:250}],revisione:{proposte:[{prima:250,dopo:125}],completa:false}});
 });
 it("JSON formalmente chiuso ma finish_reason length richiede rilettura e rimborso", async () => {
  const leggi=vi.fn().mockResolvedValueOnce(risposta(documento(),"length")).mockResolvedValueOnce(risposta(documento()));
  const rimborsa=vi.fn().mockResolvedValue({rimborsato:true});
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi,rimborsa});
  expect(rimborsa).toHaveBeenCalledTimes(1);expect(r.tentativi[0].rimborsato).toBe(true);expect(leggi.mock.calls[1][0].modalita).toBe("completa");
 });
 it("JSON rotto due volte non diventa una lettura apparentemente riuscita", async () => {
  const leggi=vi.fn().mockResolvedValue({content:'{"righe_merce":['});const rimborsa=vi.fn();
  await expect(leggiDocumentoVerificato({tipo:"ddt",leggi,rimborsa})).rejects.toBeInstanceOf(LetturaDocumentoIncompleta);expect(rimborsa).toHaveBeenCalledTimes(2);
 });
 it("se la seconda lettura fallisce conserva la prima con i dubbi", async () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],unita_misura:null}]};
  const leggi=vi.fn().mockResolvedValueOnce(risposta(d)).mockRejectedValueOnce(new Error("503"));
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});expect(r.dati).toMatchObject({revisione:{completa:false,rilettura:true},righe_merce:[{unita_misura:null}]});
 });
 it("il budget esaurito evita la seconda chiamata", async () => {
  const d={...documento(),lettura:{completa:false}};const leggi=estrai(d);
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi,ora:()=>100000,scadenza:120000});
  expect(leggi).toHaveBeenCalledTimes(1);expect(r.dati).toMatchObject({revisione:{completa:false,rilettura:false}});
 });
 it("ricostruisce righe mancanti anche inserite in mezzo senza cambiare i dati già letti", async () => {
  const d={...documento(),lettura:{completa:false,righe_rilevate:2}};
  const nuova={...documento(),righe_merce:[{codice_articolo:"B",descrizione:"Tubo",quantita:4,unita_misura:"pz"},{...documento().righe_merce[0],quantita:25}],lettura:{completa:true,righe_rilevate:2},evidenze:[{campo:"righe_merce.1.quantita",pagina:1,testo:"25 kg"}]};
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi:estrai(d,nuova)});
  expect(r.dati).toMatchObject({righe_merce:[{quantita:4},{quantita:12.5}],revisione:{proposte:[{campo:"righe_merce.1.quantita",prima:12.5,dopo:25}],completa:false}});
 });
 it.each(["numero","fornitore","righe","ambiguita"])("rifiuta seconda lettura regressiva: %s", async caso => {
  const d={...documento(),lettura:{completa:false}};
  const n=JSON.parse(JSON.stringify(documento()));
  if(caso==="numero") n.intestazione.numero_ddt="ALTRO";
  if(caso==="fornitore") n.mittente.partita_iva="DE999999999";
  if(caso==="righe") n.righe_merce=[];
  if(caso==="ambiguita") n.righe_merce.push({...n.righe_merce[0]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi:estrai(d,n)});
  expect(r.dati.righe_merce).toEqual(d.righe_merce);expect(r.dati.revisione).toMatchObject({completa:false});
 });
 it("non si fida di stati e proposte inventati dal modello", async () => {
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi:estrai({...documento(),revisione:{completa:true,proposte:[{campo:"inventato"}]}})});
  expect(r.dati.revisione).not.toHaveProperty("proposte");
 });
 it("sconti espliciti non causano falsi errori quantità per prezzo", () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],prezzo_unitario_eur:10,importo_eur:100,sconto_percentuale:20}]};
  expect(problemiLetturaDocumento("ddt",d)).toEqual([]);
 });
});
