import { describe, expect, it } from 'vitest';
import { documentoInvariatoPerSalvataggio } from '@/lib/fatturazione/salvataggioVersionato';
import { dataScadenzaDaGiorni, primaScadenzaPiano } from '@/lib/fatturazione/scadenzeFattura';

describe('recupero conservativo del salvataggio',()=>{
 const doc: Record<string, unknown> = {id:'d',company_id:'a',version:32,stato:'emessa',data_emissione:'2026-11-30',data_scadenza:null,
  totale_documento:65141.87,scadenze_pagamento:[{numero_rata:1,importo:32570.93,data_scadenza:'2027-01-31'}],
  importo_pagato:0,sdi_stato:null,pdf_url:'vecchio',updated_at:'prima'};
 it('accetta solo aggiornamenti tecnici a versione/data/PDF',()=>{
  expect(documentoInvariatoPerSalvataggio(doc,{...doc,version:33,updated_at:'dopo',pdf_url:'nuovo'})).toBe(true);
 });
 it.each([
  ['stato','in_invio'],['sdi_stato','RC'],['importo_pagato',100],['totale_documento',65142],
  ['company_id','altra'],['id','altro'],['data_scadenza','2027-02-01'],
  ['scadenze_pagamento',[{numero_rata:1,importo:32570.93,data_scadenza:'2027-02-28'}]],
 ])('non riprova dopo la modifica di %s',(campo,valore)=>{
  expect(documentoInvariatoPerSalvataggio(doc,{...doc,version:33,[campo]:valore})).toBe(false);
 });
 it('l’ordine delle proprietà JSON non causa falsi conflitti; l’ordine delle rate resta significativo',()=>{
  expect(documentoInvariatoPerSalvataggio({righe:[{a:1,b:2}]},{righe:[{b:2,a:1}]})).toBe(true);
  expect(documentoInvariatoPerSalvataggio({rate:[1,2]},{rate:[2,1]})).toBe(false);
 });
});
describe('giorni di calendario dalla fattura',()=>{
 it.each([
 ['2026-12-04',30,'2027-01-03'],['2026-12-04',60,'2027-02-02'],['2026-12-04',0,'2026-12-04'],
 ['2028-02-28',1,'2028-02-29'],['2026-03-28',2,'2026-03-30'],['2026-10-24',2,'2026-10-26'],
 ])('%s + %s giorni = %s',(base,giorni,attesa)=>expect(dataScadenzaDaGiorni(base,giorni)).toBe(attesa));
 it.each([['',30],['2026-02-31',30],['2026-12-04',-1],['2026-12-04',1.5],['2026-12-04',NaN],['2026-12-04',3651]])('rifiuta base o giorni invalidi %s %s',(base,giorni)=>expect(dataScadenzaDaGiorni(base as string,giorni as number)).toBeNull());
});

it('un piano storico con date mancanti non blocca il riepilogo',()=>{
 const piano: Record<string, string | boolean | null>[] = [{data_scadenza:null},{},{data_scadenza:'2027-01-03',pagato:false}];
 expect(primaScadenzaPiano(piano as never)).toBe('2027-01-03');
 expect(primaScadenzaPiano(piano.slice(0,2) as never)).toBeUndefined();
});
