import {describe,expect,it} from 'vitest';
import {quantitaPerUnita,quantitaOmogenea,quantitaRicevutaLegacy,formattaQuantitaPerUnita} from '@/lib/ddt/quantitaPerUnita';
import {haQuantitaRicevutaDDT,riepilogoQuantitaDDT} from '@/lib/ddt/riepilogoConsegne';
import {erroreVerificaDDT} from '@/lib/ddt/verificaNuovoDDT';
const righe=[{quantita:1000,unita_misura:'pz'},{quantita:12.5,unita_misura:'mq'},{quantita:.75,unita_misura:'ml'},{quantita:2,unita_misura:'conf'}];
describe('DDT con quantità per unità',()=>{
 it('non inventa il totale 1015.25 della fixture multipagina',()=>{
   expect(quantitaOmogenea(righe)).toBeNull();expect(quantitaRicevutaLegacy(righe,1015.25)).toBe(0);
   expect(formattaQuantitaPerUnita(righe)).toBe('1.000 pz · 12,5 mq · 0,75 ml · 2 conf');
   expect(quantitaPerUnita(righe)).toHaveLength(4);
 });
 it('l’unità si legge come sta scritta sulle righe: «48,5 m» non diventa «48,5 ml»',()=>{
   expect(formattaQuantitaPerUnita([{quantita:48.5,unita_misura:'m'}])).toBe('48,5 m');
   expect(formattaQuantitaPerUnita([{quantita:2,unita_misura:'m'},{quantita:3,unita_misura:'m'}])).toBe('5 m');
   // Scritte diverse della stessa unità: si sommano e vale il nome comune.
   expect(formattaQuantitaPerUnita([{quantita:2,unita_misura:'m²'},{quantita:3,unita_misura:'mq'}])).toBe('5 mq');
 });
 it('mantiene quantità omogenee e alias di database senza conversioni',()=>{
   expect(quantitaOmogenea([{quantita:.1,unita_misura:'PZ'},{quantita:.2,unita_misura:'PCS'}])).toBe(.3);
   expect(quantitaOmogenea([{quantita:12.5,unita_misura:'m²'},{quantita:2,unita_misura:'mq'}])).toBe(14.5);
   expect(quantitaRicevutaLegacy([{quantita:4,unita_misura:'pz'}],999)).toBe(4);
 });
 it.each([null,undefined,NaN,Infinity,-1])('quantità %s impedisce un totale fittizio',(quantita)=>{
   expect(quantitaOmogenea([{quantita,unita_misura:'pz'}])).toBeNull();
 });
 it('le unità mancanti non diventano pezzi',()=>{
   expect(quantitaOmogenea([{quantita:3,unita_misura:null}])).toBeNull();
   expect(formattaQuantitaPerUnita([{quantita:3,unita_misura:null}])).toMatch(/UM da verificare/);
 });
 it('mantiene il vecchio totale manuale soltanto senza righe',()=>{
   expect(quantitaRicevutaLegacy([],5)).toBe(5);expect(quantitaOmogenea([])).toBe(0);
   expect(quantitaRicevutaLegacy([],-4)).toBe(0);
 });
 it('le righe positive sono ricevute anche se il campo legacy vale0',()=>{
   const d={quantita_ricevuta:0,righe_quantita:righe};
   expect(haQuantitaRicevutaDDT(d)).toBe(true);expect(riepilogoQuantitaDDT(d)).toBe(formattaQuantitaPerUnita(righe));
   expect(haQuantitaRicevutaDDT({quantita_ricevuta:5,righe_quantita:[]})).toBe(true);
 });
 it('un documento esplicito senza arrivi rimane da confermare',()=>{
   const d={quantita_ricevuta:0,righe_quantita:righe,ricezione_esplicita:true};
   expect(haQuantitaRicevutaDDT(d)).toBe(false);expect(riepilogoQuantitaDDT(d)).toBe('Consegne da confermare');
 });
 it('saldi per UM escludono servizi e resi completi senza sommare unità diverse',()=>{
   const c={tipo:'ingresso' as const,destinazione:'magazzino' as const,quantita:4,unita_misura:'pz'};
   expect(haQuantitaRicevutaDDT({consegne:[c,{...c,tipo:'reso',quantita:4}]})).toBe(false);
   expect(haQuantitaRicevutaDDT({consegne:[c,{...c,tipo:'reso',quantita:100,unita_misura:'kg'}]})).toBe(true);
   expect(haQuantitaRicevutaDDT({consegne:[{...c,tipo:'servizio'}]})).toBe(false);
 });
 it('consente ricezione da righe senza richiedere un totale numerico misto',()=>{
   expect(erroreVerificaDDT({data:'2026-11-30',stato:'ricevuto',quantita:'',righe:righe.map((r,i)=>({...r,descrizione:`Articolo ${i}`})),haDocumento:false})).toBeNull();
 });
});
