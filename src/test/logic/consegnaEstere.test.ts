import {it,expect,vi} from "vitest";
import {applicaDecisioni,daCondividere,chiaveLotto} from "@/lib/fatturazione/consegnaEstere";
import {verificaConRecupero} from "@/lib/fatturazione/coppieEstere";
import {leggi} from "@/lib/fatturazione/verificaEstere";

const pdf=leggi("demo.pdf","a".repeat(64),"");
const xml=leggi("demo.xml","b".repeat(64),"<invoice/>");
const coppia={pdf,xml};

it("non ripete la scrittura se la risposta si perde dopo il commit",async()=>{
 const api=vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce({id:"unica",stato:"Già registrata"});
 expect((await verificaConRecupero(api,coppia,"1234567890",true)).id).toBe("unica");
 expect(api.mock.calls.map(c=>c[2])).toEqual([true,false]);
});
it("non propone una nuova scrittura dopo un esito incerto",async()=>{
 const api=vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce({stato:"Nuova"});
 expect((await verificaConRecupero(api,coppia,"1234567890",true)).stato).toContain("incerto");
});
it("non trasferisce conferme fiscali, file o testo OCR",()=>{
 const decisioni=daCondividere([{...pdf,revisione:"Verificata per inserimento manuale",ocr:"riservato"},{...xml,revisione:"Richiedi chiarimenti"}]);
 expect(decisioni).toEqual(["aperto","chiarire"]);
 expect(applicaDecisioni([pdf,xml],decisioni,new Set())[1].revisione).toBe("Richiedi chiarimenti");
 expect(applicaDecisioni([pdf,xml],decisioni,new Set([xml]))[1]).toBe(xml);
});
it("rifiuta revisioni incoerenti e conferme non ammesse",()=>{
 for(const dati of [[],["Ricevuta registrata"],["__proto__"],[null]]){
   expect(()=>applicaDecisioni([pdf],dati,new Set())).toThrow();
 }
});
it("distingue ordine, copie e contenuto del lotto",async()=>{
 expect(await chiaveLotto([pdf,xml])).not.toBe(await chiaveLotto([xml,pdf]));
 expect(await chiaveLotto([pdf])).not.toBe(await chiaveLotto([pdf,pdf]));
});
