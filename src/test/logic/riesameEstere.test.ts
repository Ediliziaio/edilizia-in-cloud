import {it,expect} from "vitest";
import {dataDocumento,esportaRiesame,gruppoRiesame} from "@/lib/fatturazione/riesameEstere";
import {leggi} from "@/lib/fatturazione/verificaEstere";

const r=leggi("test.pdf","abc","Meta Platforms Num. fattura FBADS-123 Data pagamento/fattura 21 ott 2024 380,00 € (EUR)");
it("normalizza le date italiane e scarta quelle impossibili",()=>{
 expect(dataDocumento(r.data)).toBe("2024-10-21");
 expect(dataDocumento("29 feb 2023")).toBe("");
 expect(dataDocumento("29 feb 2024")).toBe("2024-02-29");
});
it("un numero nel registro prevale sul recupero manuale",()=>{
 expect(gruppoRiesame(r,new Set(),{})).toBe("PDF da controllare");
 expect(gruppoRiesame(r,new Set(),{[r.numero]:1})).toBe("Possibili duplicati");
 expect(gruppoRiesame({...r,data:""},new Set(),{})).toBe("Altre verifiche");
 expect(gruppoRiesame({...r,stato:"Pagamento fallito"},new Set(),{})).toBe("Da separare");
});
it("esporta la decisione senza formule eseguibili né contenuto allegato",()=>{
 const csv=esportaRiesame([{...r,nome:"=1+1",revisione:"Conserva come allegato",ocr:"testo privato"}],()=>"PDF da controllare");
 expect(csv).toContain("'=1+1");
 expect(csv).toContain("Conserva come allegato");
 expect(csv).not.toContain("testo privato");
});
