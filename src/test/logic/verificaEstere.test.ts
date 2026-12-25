import {describe,expect,it} from "vitest";
import {leggi,confronta} from "@/lib/fatturazione/verificaEstere";

describe("Lotto estero",()=>{
 const a=leggi("a.pdf","a","DRUTEX FW123456789 Data Creaz Fatt Nr 2025-01-01 Totale dovuto: 1 000,00 EUR");
 const b={...a,tipo:"xml",hash:"b",importo:"1000"};
 it("abbina anche con Nr sulla riga della data",()=>{
   expect(confronta([a,b])[0].stato).toBe("Coppia PDF/XML");
 });
 it.each([{data:""},{data:"2025-02-01"},{importo:"1001"},{valuta:"CHF"}])("sospende se manca coerenza %o",patch=>{
   expect(confronta([a,{...b,...patch}])[1].stato).toBe("Coppia da verificare");
 });
 it("non abbina gruppi diversi",()=>{
   expect(confronta([a,{...b,gruppo:"Altro"}])[0].collegati).toEqual([]);
 });
 it("separa la copia byte per byte",()=>{
   expect(confronta([a,{...a,nome:"altro.pdf"},b]).map(x=>x.stato)).toEqual(["Coppia PDF/XML","Copia identica","Coppia PDF/XML"]);
 });
 it("non considera riuscito un pagamento fallito anche con numero",()=>{
   const r=leggi("x.pdf","x","Meta Platforms Num. fattura FBADS-123 Operazione non riuscita");
   expect(confronta([r,{...r,hash:"y"}])[0].stato).toBe("Pagamento fallito");
 });
});
it("distingue due copie Meta da transazioni diverse mantenendo il blocco",()=>{
 const pdf=(h:string,id:string)=>leggi("test.pdf",h,"Meta Platforms Num. fattura FBADS-123 Data pagamento/fattura 22 ago 2024 130,00 € (EUR) ID della transazione 123456789012-"+id);
 const a=pdf("a","123456");
 const b=pdf("b","123456");
 expect(confronta([a,b]).every(r=>r.riscontro?.includes("Stessa transazione")&&r.stato==="Numero ripetuto")).toBe(true);
 expect(confronta([a,pdf("c","654321")])[0].riscontro).toContain("Transazioni diverse");
});
it("mantiene la proforma separata dalle fatture di servizi",()=>{
 expect(leggi("test.pdf","p","FATTURA PROFORMA Meta Platforms Num. fattura FBADS-123").stato).toBe("Possibile proforma");
});
it("estrae il riferimento dell'acconto solo con intestazione univoca e data valida",()=>{
 const h="FATTURA FISCALE COTA TVA: % 0 0052 ABC2 20.12.2024 ";
 const leggiAcconto=(header:string)=>leggi("test.pdf","p",header+"Avans Acconto Totale da pagare 200 LEI / 40 EURO");
 expect(leggiAcconto(h)).toMatchObject({numero:"0052",serie:"ABC2",data:"2024-12-20",possibileAcconto:true});
 for(const testo of [h+h,h.replace("20.12","31.02"),h+" PROFORMA "])expect(leggiAcconto(testo).numero).toBe("");
});
it("suggerisce la definitiva solo con stesso fornitore e ordine singolo senza sbloccare la proforma",()=>{
 const pf=leggi("a.pdf","a","FATTURA PROFORMA C.I.F.: EN 12345678 HSIT004");
 const finale=leggi("b.pdf","b","FATTURA FINALA C.I.F.: EN 12345678 HSIT004");
 const [r]=confronta([pf,finale]);
 expect(r.stato).toBe("Possibile proforma");
 expect(r.confrontoProforma).toContain("#2");
 for(const t of ["EN 87654321 HSIT004","EN 12345678 HSIT005","EN 12345678 HSIT004 HSIT005"]){
   const b=leggi("b.pdf","b","FATTURA FINALA C.I.F.: "+t);
   expect(confronta([pf,b])[0].confrontoProforma).toContain("Nessuna");
 }
});
