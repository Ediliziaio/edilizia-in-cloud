import { expect,it } from "vitest";
import { ordineDaTabellaOda,leggiTabellaOda } from "@/lib/orders/importaTabellaOda";
it("importa quantità, prezzi italiani, IVA zero e sconto dichiarato senza AI",()=>{const x=ordineDaTabellaOda([["Descrizione","Quantità","Prezzo unitario","IVA","Sconto","Importo"],["Mattoni","10","1.250,00",0,10,11250]]);expect(x.righe[0]).toMatchObject({quantita:10,prezzo_unitario:1250,sconto_percentuale:10,iva:0});expect(x.avvisi).toEqual([]);});
it("ricava il prezzo da importo e quantità e segnala campi sconosciuti",()=>{const x=ordineDaTabellaOda([["Descrizione","Quantità","Importo"],["Mattoni",5,100]]);expect(x.righe[0].prezzo_unitario).toBe(20);expect(x.righe[0].iva).toBeNull();expect(x.avvisi).toHaveLength(1);});
it("non perde righe ambigue e segnala totale diverso e riepiloghi esclusi",()=>{const x=ordineDaTabellaOda([["Descrizione","Quantità","Prezzo","Importo","IVA"],["Tubi",2,10,50,22],["Senza prezzo",1,"","",22],["Totale","","",50,""]]);expect(x.righe).toHaveLength(2);expect(x.avvisi).toHaveLength(2);expect(x.totale).toBe(50);});
it("blocca file multi fornitore e documenti eccessivi senza troncarli",()=>{expect(()=>ordineDaTabellaOda([["Descrizione","Quantità","Prezzo","Fornitore"],["Uno",1,1,"A"],["Due",1,2,"B"]])).toThrow('più valori');expect(()=>ordineDaTabellaOda([["Descrizione","Quantità","Prezzo"],...Array.from({length:1001},()=>["X",1,1])])).toThrow('1.000');});
it("non scambia un listino senza quantità per ordine",()=>{expect(()=>ordineDaTabellaOda([["Descrizione","Prezzo"],["Mattoni",10]])).toThrow('Quantità');});
it("non sconta due volte un prezzo netto e conserva trasporti con quantità",()=>{const x=ordineDaTabellaOda([["Descrizione","Quantità","Prezzo netto","Sconto","Importo","IVA"],["Trasporto",1,90,10,90,22]]);expect(x.righe[0]).toMatchObject({descrizione:"Trasporto",prezzo_unitario:90});expect(x.avvisi).toEqual([]);});
it("un importo ambiguo non elimina lo sconto dichiarato e le date italiane sono validate",()=>{const x=ordineDaTabellaOda([["Descrizione","Quantità","Prezzo","Sconto","Importo","IVA","Data","Consegna"],["Tubi",2,90,10,180,22,"03/12/2026","31/02/2026"]]);expect(x.righe[0]).toMatchObject({prezzo_unitario:90,sconto_percentuale:10});expect(x.data).toBe('2026-12-03');expect(x.consegna).toBeNull();expect(x.avvisi).toHaveLength(2);});

it("conserva riepiloghi espliciti e conserva uno sconto fisso senza trasformarlo in un prezzo approssimativo",()=>{const r=ordineDaTabellaOda([["Descrizione","Quantità","Prezzo","Importo","IVA"],["Tubi",2,10,20,22],["Imponibile","","",20,""],["IVA","","",4.4,""],["Totale","","",24.4,""]]);expect(r).toMatchObject({imponibile:20,iva:4.4,totale:24.4});expect(ordineDaTabellaOda([["Descrizione","Quantità","Prezzo","IVA","Sconto €"],["Tubi",2,10,22,1]]).righe[0]).toMatchObject({prezzo_unitario:10,sconto_fisso:1});});
it('legge CSV con descrizioni su più righe senza perdere quantità o sconti',async()=>{
 const file={name:'ordine.csv',text:async()=> 'Descrizione;Quantità;Prezzo;IVA;Sconto\n"Materiale\nseconda riga";2;100;22;10'}as File;
 const r=await leggiTabellaOda(file);expect(r.righe).toHaveLength(1);expect(r.righe[0]).toMatchObject({descrizione:'Materiale\nseconda riga',quantita:2,prezzo_unitario:100,sconto_percentuale:10});
});
it('rifiuta CSV con virgolette non chiuse senza produrre ordine parziale',async()=>{
 const file={name:'ordine.csv',text:async()=> 'Descrizione;Quantità;Prezzo;IVA\n"Materiale;2;100;22'}as File;
 await expect(leggiTabellaOda(file)).rejects.toThrow('CSV non valido');
});
