import {it,expect} from 'vitest';
import {voceVuota} from '@/lib/computo/editorNativo';
import {applicaAbbinamentiPrezzi,problemiAbbinamento} from '@/lib/computo/abbinaPrezzi';
import {provenienzaPrezzoSchema} from '@/lib/preventivi/provenienzaPrezzo';
const ref={id:'reference',sourceId:'basilicata',sourceName:'Basilicata 2026',edition:'2026',code:'E.1',description:'Posa corrugato',unit:'m',price:5};
it('applica solo prezzi scelti preservando quantità, descrizione, costo e provenienza originale',()=>{
 const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'85',prezzo:'4.2',costo:'2'};
 const result=applicaAbbinamentiPrezzi([row],[row],new Map([[row.id,ref]]));
 expect(result[0]).toMatchObject({quantita:'85',descrizione:row.descrizione,costo:'2',prezzo:'5'});expect(provenienzaPrezzoSchema.safeParse(result[0].provenienza_prezzo).success).toBe(true);expect(row.prezzo).toBe('4.2');
});
it('rifiuta revisione obsoleta e unità composta',()=>{
 const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml/cm',quantita:'85',prezzo:'4.2'};
 expect(problemiAbbinamento(row,ref).length).toBeGreaterThan(0);
 expect(()=>applicaAbbinamentiPrezzi([row],[row],new Map([[row.id,ref]]))).toThrow('incompatibile');
 expect(()=>applicaAbbinamentiPrezzi([{...row,prezzo:'7'}],[row],new Map())).toThrow('cambiato');
});
it('lascia intatti i prezzi senza selezione',()=>{const row=voceVuota();expect(applicaAbbinamentiPrezzi([row],[row],new Map())[0]).toBe(row);});

it('separa la posa richiesta dalla fornitura e posa regionale',()=>{const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml'};expect(problemiAbbinamento(row,{...ref,description:'Fornitura e posa di tubo corrugato'}).join(' ')).toContain('anche la fornitura');});

it.each([0,-5,NaN,null])('non applica un prezzo ufficiale mancante o non valido: %s',price=>{
 const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'85',prezzo:'4.2'};
 expect(()=>applicaAbbinamentiPrezzi([row],[row],new Map([[row.id,{...ref,price}]]))).toThrow('incompatibile');
 expect(row.prezzo).toBe('4.2');
});
it('preserva quantità zero esplicite e voci non selezionate anche dal listino aziendale',()=>{
 const zero={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'0',prezzo:'4.2',costo:'2'};
 const altro={...voceVuota(),descrizione:'Altra lavorazione',unita:'cad',quantita:'2',prezzo:'35'};
 const result=applicaAbbinamentiPrezzi([zero,altro],[zero,altro],new Map([[zero.id,{...ref,sourceName:'Il mio listino',sourceId:'tenant',price:5.25}]]),true);
 expect(result[0]).toMatchObject({quantita:'0',prezzo:'5.25',costo:'2',provenienza_prezzo:{origin:'company'}});
 expect(result[1]).toBe(altro);
});

it('prepara automaticamente solo un codice esatto compatibile, senza applicare né cambiare le righe',async()=>{
 const {codiciEsattiPrezzi}=await import('@/lib/computo/abbinaPrezzi');
 const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'85',prezzo:'4.2',tariffa:'E.1'};
 expect(codiciEsattiPrezzi([row],[{id:row.id,refs:[ref]}])).toEqual({[row.id]:ref.id});
 expect(row.prezzo).toBe('4.2');
 expect(codiciEsattiPrezzi([row],[{id:row.id,refs:[ref,{...ref,id:'seconda'}]}])).toEqual({});
 expect(codiciEsattiPrezzi([{...row,unita:'mq'}],[{id:row.id,refs:[ref]}])).toEqual({});
});
