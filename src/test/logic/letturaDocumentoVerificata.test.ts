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
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita:null as null}],evidenze:[{campo:"righe_merce.0.quantita",pagina:2,testo:"Quantità illeggibile"}],lettura:{completa:true,pagine_lette:[1,2]}};
  const leggi=estrai(d,{correzioni:[{campo:"righe_merce.0.quantita",valore:25,fonte:{pagina:2,testo:"25 KG"}},{campo:"intestazione.numero_ddt",valore:"MALE",fonte:{pagina:1,testo:"MALE"}}]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",pagineAttese:2,leggi});
  expect(leggi.mock.calls[1][0]).toMatchObject({modalita:"campi",pagine:[2]});
  expect(r.dati).toMatchObject({righe_merce:[{quantita:25}],intestazione:{numero_ddt:"TEST-42"},revisione:{completa:true}});
 });
 it("non riempie un campo senza fonte né accetta percorsi arbitrari", async () => {
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita:null as null}]};
  const leggi=estrai(d,{correzioni:[{campo:"righe_merce.0.quantita",valore:25},{campo:"__proto__.inquinato",valore:"si",fonte:{pagina:1,testo:"si"}}]});
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});
  expect(r.dati).toMatchObject({righe_merce:[{quantita:null as null}],revisione:{completa:false}});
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
  const d={...documento(),righe_merce:[{...documento().righe_merce[0],unita_misura:null as null}]};
  const leggi=vi.fn().mockResolvedValueOnce(risposta(d)).mockRejectedValueOnce(new Error("503"));
  const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});expect(r.dati).toMatchObject({revisione:{completa:false,rilettura:false},righe_merce:[{unita_misura:null as null}]});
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
it("la data DDT impossibile produce una proposta sul percorso usato dall’editor", async () => {
 const d={...documento(),intestazione:{numero_ddt:"TEST-42",data_ddt:"2026-02-31"}};
 const r=await leggiDocumentoVerificato({tipo:"ddt",pagineAttese:1,leggi:estrai(d,{correzioni:[{campo:"intestazione.data_ddt",valore:"2026-02-28",fonte:{pagina:1,testo:"28/02/2026"}}]})});
 expect(r.dati).toMatchObject({intestazione:{data_ddt:"2026-02-31"},revisione:{proposte:[{campo:"intestazione.data_ddt",dopo:"2026-02-28"}],completa:false}});
});
it("un ODA con dati fiscali/date/totali errati non è dichiarato completo",()=>{
 const p=problemiLetturaDocumento("ordine_acquisto",{numero_documento:"O-1",data_documento:"2026-02-31",fornitore:{partita_iva:"12345678901"},righe:[{descrizione:"Cemento",quantita:10,unita:"kg",prezzo_unitario:10,importo:100}],imponibile:100,iva:22,totale:12.2,lettura:{completa:true,pagine_lette:[1]}},1);
 expect(p.map(x=>x.codice)).toEqual(expect.arrayContaining(["invalid_piva_fornitore","data_non_valida","ordine_totale_mismatch"]));
});
it("anche i fallback dello stesso passo condividono la scadenza",async()=>{
 let ora=0;
 const leggi=vi.fn(async passo=>{
   passo.controlloTempo.beginAttempt(100,1000);ora=70001;
   expect(passo.controlloTempo.attemptTimeoutMs(70000)).toBe(1);
   expect(()=>passo.controlloTempo.assertCanStart()).toThrow(/time/);
   return risposta(documento());
 });
 await leggiDocumentoVerificato({tipo:"ddt",leggi,ora:()=>ora,scadenza:135000});
});
it.each(["€ 12","12 kg","1,234.56"])("non dichiara valida una quantità con formato ambiguo o valore %s", quantita=>{
 const d={...documento(),righe_merce:[{...documento().righe_merce[0],quantita}]};
 expect(problemiLetturaDocumento("ddt",d)).toEqual(expect.arrayContaining([expect.objectContaining({campo:"righe_merce.0.quantita",codice:"quantita_assente"})]));
});
it("la prima foto di un documento dichiarato di due pagine resta incompleta",()=>{
 const d={...documento(),lettura:{completa:true,pagine_lette:[1],pagine_totali_dichiarate:2,problemi:["Continua alla pagina successiva"]}};
 expect(problemiLetturaDocumento("ddt",d,1).map(p=>p.codice)).toEqual(expect.arrayContaining(["parti_da_controllare","pagine_mancanti"]));
});
it("la rilettura non cancella una continuazione già rilevata solo omettendo i metadati",async()=>{
 const d={...documento(),lettura:{completa:false,pagine_lette:[1],pagine_totali_dichiarate:2,righe_rilevate:4}};
 const r=await leggiDocumentoVerificato({tipo:"ddt",pagineAttese:1,leggi:estrai(d,documento())});
 expect(r.dati).toMatchObject({lettura:{pagine_totali_dichiarate:2,righe_rilevate:4},revisione:{completa:false}});
});
it("una confidenza esplicitamente bassa avvia il controllo, senza usare il punteggio come prova",async()=>{
 const leggi=estrai({...documento(),confidence:.4},{...documento(),confidence:.9});
 const r=await leggiDocumentoVerificato({tipo:"ddt",leggi});expect(leggi).toHaveBeenCalledTimes(2);expect(leggi.mock.calls[1][0].modalita).toBe("completa");expect(r.dati.revisione).toMatchObject({rilettura:true,completa:true});
});
it("la data assente non viene scambiata per quella di oggi",async()=>{
 const d={...documento(),intestazione:{numero_ddt:"TEST-42",data_ddt:null as null}};
 const r=await leggiDocumentoVerificato({tipo:"ddt",leggi:estrai(d,{correzioni:[]})});
 expect(r.dati).toMatchObject({intestazione:{data_ddt:null as null},revisione:{completa:false,problemi:expect.arrayContaining([expect.objectContaining({campo:"intestazione.data_ddt",codice:"data_assente"})])}});
});
